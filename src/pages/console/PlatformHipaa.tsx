import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ConsoleLoading } from '@/components/console/ConsoleLoading';
import { ConsolePageHeader } from '@/components/console/ConsolePageHeader';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { getApiErrorMessage } from '@/lib/errorMessages';
import { platformHipaaService } from '@/services/platformHipaa.service';

const FEATURE_LABEL: Record<string, string> = {
  managed_ai: 'Odly AI (our AI key)',
  non_bedrock_ai: 'AI providers other than Amazon Bedrock',
  posthog: 'Product analytics (PostHog)',
  slack_channel: 'Slack as a message channel (Slack alerts stay on)',
  telegram: 'Telegram',
  whatsapp: 'WhatsApp',
  gmail: 'Gmail sign-in and sync',
  jira: 'Jira',
  confluence: 'Confluence',
  custom_api: 'Custom APIs',
  zendesk: 'Zendesk import',
  remote_images: 'Remote pictures in mail',
  tracking: 'Public tracking pages',
  chat_widget: 'Chat widgets',
  turnstile: 'Cloudflare Turnstile bot check',
  stripe: 'Stripe payments',
  external_tenant_db: 'A workspace database outside this server',
};

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <Card>
    <CardHeader>
      <CardTitle>{title}</CardTitle>
    </CardHeader>
    <CardContent className="text-sm">{children}</CardContent>
  </Card>
);

const Lines = ({ items, empty }: { items: string[]; empty: string }) =>
  items.length === 0 ? (
    <p className="text-muted-foreground">{empty}</p>
  ) : (
    <ul className="space-y-1">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );

/**
 * Platform console: HIPAA mode, read only. The mode, the approved addresses and the regions are
 * server settings (owner decision), so this page shows them and changes nothing.
 */
const PlatformHipaa = () => {
  const { data, error, isLoading } = useQuery({
    queryKey: ['platform-hipaa'],
    queryFn: platformHipaaService.get,
    retry: false,
  });
  if (isLoading) return <ConsoleLoading />;

  return (
    <div className="space-y-6">
      <ConsolePageHeader
        title="HIPAA mode"
        description="What this server may connect to. Read only."
      />
      {!data ? (
        <Alert variant="danger">
          {getApiErrorMessage(error) ??
            'HIPAA mode could not be read. Reload the page to try again.'}
        </Alert>
      ) : (
        <>
          {data.invalidSettings.length > 0 && (
            <Alert variant="warning">
              The server could not read these settings: {data.invalidSettings.join(', ')}. Correct
              them on the server and restart it.
            </Alert>
          )}
          <Section title="Mode">
            {data.enabled ? (
              <Badge variant="success">HIPAA mode is on</Badge>
            ) : (
              <p>HIPAA mode is off.</p>
            )}
          </Section>
          {data.enabled && (
            <>
              <Section title="Approved addresses">
                <Lines items={data.allowedHosts} empty="None." />
              </Section>
              <Section title="AWS regions">
                <Lines items={data.awsRegions} empty="None." />
              </Section>
              <Section title="Off in HIPAA mode">
                <Lines
                  items={data.blockedFeatures.map((key) => FEATURE_LABEL[key] ?? key)}
                  empty="None."
                />
              </Section>
            </>
          )}
          <Section title="How to change this">
            <p>
              Set HIPAA_MODE, HIPAA_ALLOWED_HOSTS and HIPAA_AWS_REGIONS in the server settings (the
              .env file), then restart the server. They cannot be changed here.
            </p>
            <p>
              The frontend container needs the same HIPAA_MODE value. Set it there too, then
              recreate and restart that container. If this is missed, its pages keep the Google
              Fonts links and still allow Cloudflare.
            </p>
          </Section>
        </>
      )}
    </div>
  );
};

export default PlatformHipaa;
