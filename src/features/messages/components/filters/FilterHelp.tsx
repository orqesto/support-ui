/**
 * The help above a filter's value list. A plain string is one paragraph; a list is one line per
 * entry, with its own scroll so the search box and the options stay in view.
 */
export const FilterHelp = ({
  help,
  label,
  className,
}: {
  help: string | string[];
  label: string;
  className: string;
}) =>
  typeof help === 'string' ? (
    <p className={className}>{help}</p>
  ) : (
    // The scroller takes focus so a keyboard can scroll it (Safari skips it otherwise); the
    // list keeps its role because `list-none` makes VoiceOver drop it.
    <div
      tabIndex={0}
      role="region"
      aria-label={`${label} help`}
      className={`${className} max-h-36 overflow-y-auto`}
    >
      <ul role="list" data-testid="filter-help-list" className="list-none m-0 p-0">
        {help.map((entry) => (
          <li key={entry}>{entry}</li>
        ))}
      </ul>
    </div>
  );
