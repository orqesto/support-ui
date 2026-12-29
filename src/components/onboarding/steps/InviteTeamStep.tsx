import { withoutUpgrade } from '@/lib/withoutUpgrade';
import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle, UserPlus, UserRoundPlus } from 'lucide-react';
import { CreateUserModal, invitationService, InviteUserModal } from '@/features/settings';
import { Button } from '@/components/ui/Button';
import { subscriptionService } from '@/services/subscription.service';
import { userService } from '@/services/user.service';
import { useAuthStore } from '@/stores/authStore';
import { useOnboardingStore } from '@/stores/onboardingStore';
import { TeamPresetPicker } from './TeamPresetPicker';
import { logger } from '@/lib/logger';
import type { OrganizationRole } from '@/types/roles';

// The seed plans use 999999 as a sentinel for "unlimited"; treat anything at or
// above it as no cap rather than showing "N of 999999 seats used".
const UNLIMITED_SEATS = 999999;

type AddedMember = { email: string; kind: 'invited' | 'created' };

/**
 * Step 5 — grow the team (optional). Two ways to add people, both capped
 * by the plan's user limit (enforced on the backend for invites and direct
 * creation alike): invite by email, or create an account directly with a
 * password. Remaining seats are surfaced so the admin knows the plan ceiling
 * before they hit it. Not the last step — Knowledge (and Payment, with billing) follow.
 */
export const InviteTeamStep = ({
  registerBeforeNext,
}: {
  /** The wizard's Next waits for this: it saves unsaved team ticks first. */
  registerBeforeNext?: (beforeNext: (() => Promise<boolean>) | null) => void;
}) => {
  const selectedOrganizationId = useAuthStore((state) => state.selectedOrganizationId);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [added, setAdded] = useState<AddedMember[]>([]);
  const [seats, setSeats] = useState<{ used: number; limit: number } | null>(null);
  // A workspace made on the team-presets path picks its teams first, so an invite can name them.
  const teamsFromPresets =
    useOnboardingStore((state) => state.onboarding)?.teamsFromPresets === true;
  const [teamsSettled, setTeamsSettled] = useState(false);
  const teamsPending = teamsFromPresets && !teamsSettled;
  const settleTeams = () => setTeamsSettled(true);

  const loadSeats = () => {
    subscriptionService
      .getUsage()
      .then((usage) => setSeats({ used: usage.current.users, limit: usage.limits.users }))
      .catch((error: unknown) => {
        // Non-fatal: the backend still enforces the cap on invite/create, so a
        // failed usage read just hides the seat hint rather than blocking.
        logger.error('Failed to load seat usage for onboarding:', error);
      });
  };

  useEffect(() => {
    loadSeats();
  }, []);

  const unlimited = seats !== null && seats.limit >= UNLIMITED_SEATS;
  const remaining = seats === null ? null : Math.max(0, seats.limit - seats.used);
  const atLimit = !unlimited && remaining !== null && remaining <= 0;
  const addLocked = atLimit || teamsPending;

  const recordAdded = (email: string, kind: AddedMember['kind']) =>
    setAdded((prev) =>
      prev.some((existing) => existing.email === email) ? prev : [...prev, { email, kind }]
    );

  const handleInvite = async (
    email: string,
    role: OrganizationRole,
    departmentIds: number[],
    organizationId: number,
    senderIntegrationId?: number
  ) => {
    await invitationService.invite(email, role, departmentIds, organizationId, senderIntegrationId);
    recordAdded(email, 'invited');
    loadSeats();
  };

  const handleCreate = async (data: {
    email: string;
    password: string;
    firstName: string;
    lastName?: string;
    position?: string;
    role?: 'admin' | 'user';
    organizationRole: OrganizationRole;
    departmentIds: number[];
  }) => {
    const user = await userService.create(data);
    recordAdded(user.email, 'created');
    loadSeats();
  };

  return (
    <div className="space-y-4">
      {teamsFromPresets && (
        <TeamPresetPicker
          onSaved={settleTeams}
          onSkip={settleTeams}
          onNotNeeded={settleTeams}
          registerBeforeNext={registerBeforeNext}
        />
      )}

      <p className="text-sm text-muted-foreground">
        Add the people who&apos;ll handle threads. Invite them by email (they get a signup link) or
        create an account directly with a password. You can add more anytime from the Users page.
      </p>

      {seats !== null && (
        <p className="text-sm text-muted-foreground">
          {unlimited
            ? `${seats.used} ${seats.used === 1 ? 'person' : 'people'} · unlimited seats on your plan`
            : `${seats.used} of ${seats.limit} seats used${
                remaining !== null && remaining > 0 ? ` · ${remaining} left` : ''
              }`}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={addLocked} onClick={() => setInviteOpen(true)}>
          <UserPlus className="mr-2 h-4 w-4" />
          Invite someone
        </Button>
        <Button variant="outline" disabled={addLocked} onClick={() => setCreateOpen(true)}>
          <UserRoundPlus className="mr-2 h-4 w-4" />
          Create a user
        </Button>
      </div>

      {teamsPending && (
        <p className="text-sm text-muted-foreground">
          Save your teams first, so you can add people to them.
        </p>
      )}

      {atLimit && (
        <p className="flex items-center gap-2 rounded-md border border-border bg-muted/30 p-3 text-sm text-warning">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {withoutUpgrade(
            "You've reached your plan's user limit. Upgrade your plan to add more seats."
          )}
        </p>
      )}

      {added.length > 0 && (
        <ul className="space-y-1">
          {added.map((member) => (
            <li key={member.email} className="flex items-center gap-2 text-sm text-foreground">
              <CheckCircle className="h-4 w-4 text-muted-foreground" />
              {member.email} {member.kind === 'created' ? 'created' : 'invited'}
            </li>
          ))}
        </ul>
      )}

      <InviteUserModal
        isOpen={inviteOpen}
        onClose={() => setInviteOpen(false)}
        onInvite={handleInvite}
        prefilledOrganizationId={selectedOrganizationId ?? undefined}
      />
      <CreateUserModal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreate={handleCreate}
      />
    </div>
  );
};
