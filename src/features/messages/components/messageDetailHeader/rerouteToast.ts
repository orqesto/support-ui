/**
 * What the single Reanalyse tells the agent about the team/category re-decision
 * (`data.reroute` of POST /api/messages/:id/analyze). An older backend sends none: no toast.
 */
export type RerouteOutcomeWire = {
  outcome: string;
  from?: unknown;
  to?: unknown;
  method: 'rules' | 'ai' | 'router' | 'keep' | null;
};

export type RerouteToast = { tone: 'success' | 'warning'; text: string };

const BY: Record<string, string> = {
  rules: ' by the current rules',
  ai: ' by AI',
  router: ' by similarity to earlier threads',
  keep: '',
};

export const rerouteToast = (
  reroute: RerouteOutcomeWire | null | undefined
): RerouteToast | null => {
  if (!reroute || typeof reroute.outcome !== 'string') return null;
  const how = reroute.method ? (BY[reroute.method] ?? '') : '';
  const lead = `Reanalysed. Team and category re-decided${how}`;
  switch (reroute.outcome) {
    case 'moved':
      return { tone: 'success', text: `${lead}: moved to another team.` };
    case 'categorised':
      return { tone: 'success', text: `${lead}: category changed, team stays.` };
    case 'unchanged':
      return { tone: 'success', text: 'Reanalysed. Team and category stay as they were.' };
    case 'not_permitted':
      return {
        tone: 'warning',
        text: 'Reanalysed, but team and category were not re-decided: that needs permission to manage messages.',
      };
    case 'filtered':
      return {
        tone: 'warning',
        text: 'This thread is filtered out, so its team and category were not re-decided.',
      };
    case 'not_routable':
      return {
        tone: 'warning',
        text: 'Reanalysed, but this thread cannot be routed (not an email, or imported history).',
      };
    case 'failed':
      return {
        tone: 'warning',
        text: 'Reanalysed, but the team and category could not be re-decided.',
      };
    case 'stale':
      return {
        tone: 'success',
        text: 'Reanalysed. The thread changed meanwhile, so its team stays as it is.',
      };
    default:
      return { tone: 'success', text: 'Reanalysed.' };
  }
};
