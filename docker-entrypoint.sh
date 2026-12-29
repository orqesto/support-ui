#!/bin/sh
# Starts the image. HIPAA_MODE unset, empty or false: the stock nginx start, nothing is changed.
# Anything else counts as ON (the same as the backend): the page is served without the Google Fonts
# links, and the security header does not allow Cloudflare.
# The changed copies go to a temporary folder, so a read-only or non-root container works. If they
# cannot be made, the container does not start: it never serves the unchanged page in HIPAA mode.
set -eu

# Exact words only, as the backend reads it: "FALSE" or " false" counts as on.
mode="${HIPAA_MODE:-}"
if [ -z "$mode" ] || [ "$mode" = "false" ] || [ "${1:-}" != "nginx" ]; then
  exec /docker-entrypoint.sh "$@"
fi
if [ "$mode" != "true" ]; then
  echo "HIPAA_MODE could not be read: it counts as on" >&2
fi

dir=$(mktemp -d "${TMPDIR:-/tmp}/odly-hipaa.XXXXXX")
mkdir "$dir/html" "$dir/conf.d"
chmod -R a+rX "$dir"

# One tag can span lines: join them, drop every <link> to Google Fonts, put the lines back.
tr '\n' '\001' < /usr/share/nginx/html/index.html |
  sed 's/<link[^>]*fonts\.\(googleapis\|gstatic\)\.com[^>]*>//g' |
  tr '\001' '\n' > "$dir/html/index.html"
sed -e 's# https://challenges\.cloudflare\.com##g' \
    -e "s#^\( *\)index index\.html;#&\n\1location = /index.html { root $dir/html; }#" \
    /etc/nginx/conf.d/default.conf > "$dir/conf.d/default.conf"
sed "s#/etc/nginx/conf\.d/#$dir/conf.d/#" /etc/nginx/nginx.conf > "$dir/nginx.conf"
chmod -R a+rX "$dir"

# The result is checked, not assumed.
if grep -q 'fonts\.g' "$dir/html/index.html" ||
  ! grep -q '<div id="root">' "$dir/html/index.html" ||
  grep -q 'cloudflare' "$dir/conf.d/default.conf" ||
  ! grep -q "root $dir/html;" "$dir/conf.d/default.conf" ||
  ! grep -q "$dir/conf.d/" "$dir/nginx.conf"; then
  echo "HIPAA mode: the page could not be prepared, so it is not served" >&2
  exit 1
fi

shift
exec /docker-entrypoint.sh nginx -c "$dir/nginx.conf" "$@"
