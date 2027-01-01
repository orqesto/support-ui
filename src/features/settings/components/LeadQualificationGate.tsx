import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useBackendVersion } from '@/hooks/useBackendVersion';
import { apiClient } from '@/lib/api-client';
import { LeadQualificationSection } from './LeadQualificationSection';

/**
 * Lead qualification, or the notice that the plan does not include it. Nothing is shown until the
 * plan has answered, so the section never flashes for a workspace that does not have it.
 */
export const LeadQualificationGate = () => {
  const navigate = useNavigate();
  const { data: backendVersion } = useBackendVersion();
  // When no billing provider is configured, plans are assigned by an admin, not purchased, so
  // the notice drops the pricing button and just states the feature is not in the plan.
  const billingEnabled = backendVersion?.billingEnabled ?? false;
  const [included, setIncluded] = useState<boolean | null>(null);

  useEffect(() => {
    apiClient
      .get<{ success: boolean; data: { plan: { features: Record<string, boolean> } } }>(
        '/api/subscriptions/current'
      )
      .then((res) => setIncluded(res.data.data.plan.features.leadQualification === true))
      .catch(() => setIncluded(false));
  }, []);

  if (included === null) return null;
  if (included) return <LeadQualificationSection />;
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center gap-4">
      <Lock className="w-10 h-10 text-muted-foreground" />
      <div>
        <p className="font-semibold">Lead qualification is not included in your plan</p>
        <p className="text-sm text-muted-foreground mt-1">
          {billingEnabled
            ? 'Upgrade to Enterprise or Admin plan to access AI lead qualification.'
            : 'AI lead qualification isn’t enabled for your plan. Contact your administrator to enable it.'}
        </p>
      </div>
      {billingEnabled && <Button onClick={() => navigate('/pricing')}>View Plans</Button>}
    </div>
  );
};
