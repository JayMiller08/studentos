// @vitest-environment jsdom
import axe from 'axe-core'
import * as React from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FriendEntry } from '@/services/friends-service'
import type {
  MySquad,
  SquadInvitation,
  SquadNudge,
  SquadQuestsBoard,
  SquadStanding,
} from '@/services/squad-service'
import type { Profile } from '@/types/models'

const state = {
  profile: {
    id: 'u1',
    handle: null,
    full_name: 'Ayanda Mokoena',
    level: 4,
    current_streak: 5,
    longest_streak: 10,
    last_active_date: null,
    streak_freezes: 1,
  } as Partial<Profile>,
  squad: null as MySquad | null,
  board: [] as SquadStanding[],
  quests: null as SquadQuestsBoard | null,
  activity: [] as SquadNudge[],
  invitations: [] as SquadInvitation[],
  friends: [] as FriendEntry[],
  create: vi.fn(),
  join: vi.fn(),
  remove: vi.fn(),
  rename: vi.fn(),
  nudge: vi.fn(),
  claimQuest: vi.fn(),
  sendInvite: vi.fn(),
  respondInvite: vi.fn(),
  cancelInvite: vi.fn(),
  sendFriendRequest: vi.fn(),
  respondFriendRequest: vi.fn(),
  setHandle: vi.fn(),
}

const mutation = (fn: ReturnType<typeof vi.fn>) => ({ mutate: fn, isPending: false })

vi.mock('@/app/providers/auth-provider', () => ({
  useAuth: () => ({
    user: { id: 'u1', email: 'ayanda@example.com' },
    profile: state.profile,
    status: 'authenticated',
    retryProfile: vi.fn(),
  }),
}))

vi.mock('@/features/squad/hooks', () => ({
  SQUAD_REFRESH_MS: 60_000,
  useMySquad: () => ({ data: state.squad, isLoading: false, isError: false }),
  useSquadBoard: () => ({ data: state.board, isLoading: false, isError: false }),
  useSquadQuests: () => ({ data: state.quests, isLoading: false, isError: false }),
  useClaimSquadQuest: () => mutation(state.claimQuest),
  useSquadActivity: () => ({ data: state.activity, isLoading: false, isError: false }),
  useSquadInvitations: () => ({ data: state.invitations, isLoading: false, isError: false }),
  usePublicProfile: () => ({ data: null, isLoading: false, isError: false }),
  useSquadInvitePreview: () => ({ data: null, isLoading: false, isError: false }),
  useCreateSquad: () => mutation(state.create),
  useJoinSquad: () => mutation(state.join),
  useRemoveSquadMember: () => mutation(state.remove),
  useLeaveSquad: () => mutation(vi.fn()),
  useRenameSquad: () => mutation(state.rename),
  useNewSquadCode: () => mutation(vi.fn()),
  useSendSquadNudge: () => mutation(state.nudge),
  useSendSquadInvite: () => mutation(state.sendInvite),
  useRespondSquadInvite: () => mutation(state.respondInvite),
  useCancelSquadInvite: () => mutation(state.cancelInvite),
  useSetProfileHandle: () => mutation(state.setHandle),
}))

vi.mock('@/features/friends/hooks', () => ({
  useMyFriends: () => ({ data: state.friends, isLoading: false, isError: false }),
  useSendFriendRequest: () => mutation(state.sendFriendRequest),
  useRespondFriendRequest: () => mutation(state.respondFriendRequest),
}))

vi.mock('@/features/squad/use-squad-presence', () => ({
  useSquadChannel: () => ({ broadcastUpdate: vi.fn() }),
  usePublishFocusPresence: () => ({ broadcastUpdate: vi.fn() }),
  useGlobalFocusPresence: () => ({ broadcastUpdate: vi.fn() }),
}))

const { SquadPage } = await import('@/features/squad/squad-page')
const { SquadCard } = await import('@/features/squad/squad-card')
const { CoFocusBar } = await import('@/features/squad/co-focus-bar')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root | null = null
let container: HTMLElement | null = null

beforeEach(() => {
  state.profile = {
    id: 'u1',
    handle: null,
    full_name: 'Ayanda Mokoena',
    level: 4,
    current_streak: 5,
    longest_streak: 10,
    last_active_date: null,
    streak_freezes: 1,
  }
  state.squad = null
  state.board = []
  state.quests = null
  state.activity = []
  state.invitations = []
  state.friends = []
  state.create.mockReset()
  state.join.mockReset()
  state.remove.mockReset()
  state.rename.mockReset()
  state.nudge.mockReset()
  state.claimQuest.mockReset()
  state.sendInvite.mockReset()
  state.respondInvite.mockReset()
  state.cancelInvite.mockReset()
  state.sendFriendRequest.mockReset()
  state.respondFriendRequest.mockReset()
  state.setHandle.mockReset()
})

afterEach(() => {
  React.act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

function render(node: React.ReactNode): HTMLElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  React.act(() => root!.render(<MemoryRouter>{node}</MemoryRouter>))
  return container
}

async function violations(element: HTMLElement) {
  const results = await axe.run(element, { rules: { 'color-contrast': { enabled: false } } })
  return results.violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => `${violation.id}: ${violation.help}`)
}

function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  React.act(() => {
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const input = (element: HTMLElement, label: string, nth = 0) =>
  [...element.querySelectorAll('label')]
    .filter((node) => node.textContent === label)
    .map((node) => element.querySelector<HTMLInputElement>(`#${CSS.escape(node.htmlFor)}`)!)[nth]!

const submit = (element: HTMLElement, text: string) =>
  React.act(() => [...element.querySelectorAll('button')].find((button) => button.textContent?.includes(text))!.click())

const squad = (overrides: Partial<MySquad> = {}): MySquad => ({
  id: 's1',
  name: 'Focus Crew',
  joinCode: 'ABCDEFGH',
  role: 'owner',
  handle: 'night_owl',
  memberCount: 4,
  ...overrides,
})

const standing = (handle: string, weeklyXp: number, overrides: Partial<SquadStanding> = {}): SquadStanding => ({
  handle,
  isMe: false,
  role: 'member',
  weeklyXp,
  streak: 3,
  focusMode: null,
  focusStartedAt: null,
  focusEndsAt: null,
  isFocusing: false,
  ...overrides,
})

const board = [
  standing('thandi_m', 240, { isFocusing: true, focusMode: 'pomodoro' }),
  standing('lebo_k', 185, { isFocusing: true, focusMode: 'deep_work' }),
  standing('night_owl', 100, { isMe: true, role: 'owner' }),
  standing('sipho22', 60, { streak: 0 }),
]

describe('outside a squad', () => {
  it('offers both ways in, QR scan, and privacy note with no serious violations', async () => {
    const element = render(<SquadPage />)
    expect(element.textContent).toContain('Start a squad')
    expect(element.textContent).toContain('Join with a code')
    expect(element.textContent).toContain('Scan QR code')
    expect(element.textContent).toContain('What your squad sees')
    expect(element.textContent).toContain('never your name or email')
    expect(await violations(element)).toEqual([])
  }, 15_000)

  it('shows profile link, share profile, and share QR image controls once a handle is claimed', async () => {
    state.profile = { ...state.profile, handle: 'night_owl' }
    const element = render(<SquadPage />)
    expect(element.textContent).toContain('@night_owl')
    expect(element.textContent).toContain('Copy profile link')
    expect(element.textContent).toContain('Share profile')
    expect(element.textContent).toContain('Share QR image')
    expect(element.textContent).toContain('Save PNG')
    expect(element.querySelector('svg[role="img"]')).not.toBeNull()
    expect(await violations(element)).toEqual([])
  }, 15_000)

  it('shows incoming squad invitations with Accept and Decline', () => {
    state.profile = { ...state.profile, handle: 'night_owl' }
    state.invitations = [
      {
        id: 'inv-1',
        direction: 'incoming',
        squadName: 'Evening Grinders',
        inviterHandle: 'thandi_m',
        inviteeHandle: 'night_owl',
        memberCount: 3,
        isFull: false,
        createdAt: new Date().toISOString(),
      },
    ]
    const element = render(<SquadPage />)
    expect(element.textContent).toContain('Squad invitations')
    expect(element.textContent).toContain('Evening Grinders')
    expect(element.textContent).toContain('@thandi_m')
    submit(element, 'Accept')
    expect(state.respondInvite).toHaveBeenCalledWith(
      { inviteId: 'inv-1', action: 'accept', handle: 'night_owl' },
      expect.objectContaining({ onError: expect.any(Function) }),
    )
    submit(element, 'Decline')
    expect(state.respondInvite).toHaveBeenCalledWith({ inviteId: 'inv-1', action: 'decline' })
  })

  it('never fills the handle from the user’s real name', () => {
    const element = render(<SquadPage />)
    expect(input(element, 'Your handle', 0).value).toBe('')
    expect(input(element, 'Your handle', 1).value).toBe('')
  })

  it('validates locally before calling create/join', () => {
    const element = render(<SquadPage />)
    type(input(element, 'Squad name'), 'x')
    type(input(element, 'Your handle', 0), 'night_owl')
    submit(element, 'Start squad')
    expect(element.querySelector('[role="alert"]')?.textContent).toBe('A squad name is 2 to 40 characters.')
    expect(state.create).not.toHaveBeenCalled()

    type(input(element, 'Squad name'), 'Focus Crew')
    submit(element, 'Start squad')
    expect(state.create).toHaveBeenCalledWith(
      { name: 'Focus Crew', handle: 'night_owl' },
      expect.objectContaining({ onError: expect.any(Function) }),
    )
  })

  it('surfaces server refusal inline on join/create', () => {
    state.join.mockImplementation((_args, options) => {
      options?.onError?.(new Error('Someone in that squad already goes by "night_owl". Pick another handle.'))
    })
    const element = render(<SquadPage />)
    type(input(element, 'Squad code'), 'abcd-efgh')
    type(input(element, 'Your handle', 1), 'night_owl')
    submit(element, 'Join squad')
    expect(element.textContent).toContain('already goes by "night_owl"')
  })
})

describe('in a squad', () => {
  beforeEach(() => {
    state.profile = { ...state.profile, handle: 'night_owl' }
    state.squad = squad()
    state.board = board
  })

  it('shows standings, live focus status, place, code, QR and share controls with no serious violations', async () => {
    const element = render(<SquadPage />)
    expect(element.textContent).toContain('Focus Crew')
    expect(element.textContent).toContain('3rd')
    expect(element.textContent).toContain('ABCD-EFGH')
    expect(element.textContent).toContain('Pomodoro')
    expect(element.textContent).toContain('Deep work')
    expect(element.textContent).toContain('Copy link')
    expect(element.textContent).toContain('Share QR image')
    expect(element.textContent).toContain('Copy profile link')
    expect(element.textContent).toContain('Share profile')
    const rows = [...element.querySelectorAll('tbody tr')]
    expect(rows.map((row) => row.querySelector('td')!.textContent)).toEqual(['1', '2', '3', '4'])
    expect(await violations(element)).toEqual([])
  }, 15_000)

  it('marks the user’s own row and no other', () => {
    const element = render(<SquadPage />)
    const mine = [...element.querySelectorAll('tbody tr')].filter((row) => row.getAttribute('aria-current') === 'true')
    expect(mine).toHaveLength(1)
    expect(mine[0]!.textContent).toContain('night_owl')
    expect(mine[0]!.textContent).toContain('You')
  })

  it('gives the owner remove buttons on teammates and nudge buttons on teammates', () => {
    const element = render(<SquadPage />)
    const removes = [...element.querySelectorAll('button')]
      .map((button) => button.getAttribute('aria-label'))
      .filter((label) => label?.startsWith('Remove'))
    expect(removes).toEqual([
      'Remove thandi_m from the squad',
      'Remove lebo_k from the squad',
      'Remove sipho22 from the squad',
    ])
    const nudges = [...element.querySelectorAll('button')]
      .map((button) => button.getAttribute('aria-label'))
      .filter((label) => label?.startsWith('Nudge'))
    expect(nudges).toEqual(['Nudge thandi_m', 'Nudge lebo_k', 'Nudge sipho22'])
  })

  it('renders recent activity feed nudges', () => {
    state.activity = [
      {
        id: 'n1',
        senderHandle: 'thandi_m',
        recipientHandle: 'night_owl',
        kind: 'cheer',
        createdAt: new Date().toISOString(),
        isFromMe: false,
        isForMe: true,
      },
    ]
    const element = render(<SquadPage />)
    expect(element.textContent).toContain('thandi_m')
    expect(element.textContent).toContain('cheered')
  })
})

describe('the dashboard tile', () => {
  it('shows top three, user position, and live focusing count', async () => {
    state.squad = squad()
    state.board = [
      standing('a_one', 300, { isFocusing: true, focusMode: 'pomodoro' }),
      standing('b_two', 200),
      standing('c_three', 150),
      ...board.slice(2),
    ]
    const element = render(<SquadCard />)
    expect(element.textContent).toContain("You're 4th of 5")
    expect(element.textContent).toContain('1 focusing live')
    expect(await violations(element)).toEqual([])
  })

  it('invites a user who is not in one', () => {
    const element = render(<SquadCard />)
    expect(element.textContent).toContain('Not in one yet')
    expect(element.querySelector('a')!.getAttribute('href')).toBe('/app/squad')
  })
})

describe('regression guards', () => {
  it('lets a user with no profile handle edit the handle input in IncomingInvitesCard without fighting them', () => {
    state.profile = { ...state.profile, handle: null }
    state.invitations = [
      {
        id: 'inv-2',
        direction: 'incoming',
        squadName: 'Study Owls',
        inviterHandle: 'thandi_m',
        inviteeHandle: 'newbie',
        memberCount: 2,
        isFull: false,
        createdAt: new Date().toISOString(),
      },
    ]
    const element = render(<SquadPage />)
    const handleInput = input(element, 'Choose your handle before accepting')
    type(handleInput, 'custom_one')
    expect(handleInput.value).toBe('custom_one')
    type(handleInput, '')
    expect(handleInput.value).toBe('')
  })

  it('renders CoFocusBar with clickable focusing teammates and invite trigger', () => {
    state.squad = squad()
    state.board = board
    const element = render(<CoFocusBar />)
    expect(element.textContent).toContain('Focus Crew')
    expect(element.textContent).toContain('@thandi_m')
    expect(element.textContent).toContain('@lebo_k')
    expect(element.querySelector('a[href="/u/thandi_m"]')).not.toBeNull()
    const inviteBtn = [...element.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Invite @sipho22'),
    )!
    React.act(() => inviteBtn.click())
    expect(state.nudge).toHaveBeenCalledWith(
      { targetHandle: 'sipho22', kind: 'focus_invite' },
      expect.objectContaining({ onSuccess: expect.any(Function) }),
    )
  })

  it('renders Squad Quests with progress, contributor breakdown, and claim actions', () => {
    state.squad = squad()
    state.board = board
    state.quests = {
      weekStart: '2026-12-21',
      memberCount: 4,
      scaleCount: 4,
      quests: [
        {
          id: 'squad-focus-60',
          slot: 0,
          title: 'Focus sprint',
          description: 'Log collective focus time across the squad this week.',
          metric: 'focus_minutes',
          perMemberTarget: 60,
          target: 240,
          reward: 60,
          progress: 260,
          myContribution: 90,
          claimed: false,
          contributors: [
            { handle: 'thandi_m', amount: 110, isMe: false },
            { handle: 'night_owl', amount: 90, isMe: true },
            { handle: 'lebo_k', amount: 60, isMe: false },
          ],
        },
        {
          id: 'squad-days-3',
          slot: 1,
          title: 'Show up together',
          description: 'Keep squad streaks alive across active study days this week.',
          metric: 'active_days',
          perMemberTarget: 3,
          target: 12,
          reward: 60,
          progress: 12,
          myContribution: 0,
          claimed: false,
          contributors: [
            { handle: 'thandi_m', amount: 6, isMe: false },
            { handle: 'lebo_k', amount: 6, isMe: false },
          ],
        },
        {
          id: 'squad-xp-100',
          slot: 2,
          title: 'Point rally',
          description: 'Earn combined squad XP from focus, habits, and study sessions.',
          metric: 'weekly_xp',
          perMemberTarget: 100,
          target: 400,
          reward: 50,
          progress: 450,
          myContribution: 120,
          claimed: true,
          contributors: [{ handle: 'night_owl', amount: 120, isMe: true }],
        },
      ],
      sweep: {
        id: 'squad-sweep',
        completedCount: 3,
        totalQuests: 3,
        reward: 75,
        canClaim: true,
        hasContributed: true,
        claimed: false,
      },
    }

    const element = render(<SquadPage />)
    expect(element.textContent).toContain('Squad quests')
    expect(element.textContent).toContain('3/3 done')
    expect(element.textContent).toContain('Focus sprint')
    expect(element.textContent).toContain('Log activity to claim')

    // Expand contributor breakdown
    const breakdownBtn = [...element.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Breakdown'),
    )!
    React.act(() => breakdownBtn.click())
    expect(element.textContent).toContain('You (@night_owl)')

    state.claimQuest.mockImplementation((_id: string, opts?: { onSettled?: () => void }) => {
      opts?.onSettled?.()
    })

    // Claim completed quest
    const claimQuestBtn = [...element.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Claim +60 XP'),
    )!
    React.act(() => claimQuestBtn.click())
    expect(state.claimQuest).toHaveBeenCalledWith(
      'squad-focus-60',
      expect.objectContaining({ onSuccess: expect.any(Function), onSettled: expect.any(Function) }),
    )

    // Claim 3/3 sweep bonus
    const claimSweepBtn = [...element.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Claim +75 XP'),
    )!
    React.act(() => claimSweepBtn.click())
    expect(state.claimQuest).toHaveBeenCalledWith(
      'squad-sweep',
      expect.objectContaining({ onSuccess: expect.any(Function), onSettled: expect.any(Function) }),
    )
  })

  it('prompts the owner via a Rename squad button and dialog instead of an inline input', () => {
    state.squad = squad()
    state.board = board
    const element = render(<SquadPage />)

    // No inline squad-name input until the button is clicked
    expect(element.querySelector('input[value="Focus Crew"]')).toBeNull()

    const renameTrigger = [...element.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Rename squad'),
    )!
    expect(renameTrigger).toBeDefined()
    React.act(() => renameTrigger.click())

    const dialog = document.body.querySelector('[role="dialog"]')!
    expect(dialog).not.toBeNull()
    expect(dialog.textContent).toContain('Rename squad')

    const nameInput = dialog.querySelector<HTMLInputElement>('input')!
    expect(nameInput.value).toBe('Focus Crew')

    // Invalid name shows alert instead of submitting
    type(nameInput, 'x')
    const form = nameInput.closest('form')!
    React.act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain('2 to 40')
    expect(state.rename).not.toHaveBeenCalled()

    // Valid name submits rename mutation
    type(nameInput, 'Lock In Crew')
    React.act(() => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(state.rename).toHaveBeenCalledWith(
      'Lock In Crew',
      expect.objectContaining({ onSuccess: expect.any(Function), onError: expect.any(Function) }),
    )
  })

  it('shows incoming friend requests on the Squad page with one-tap Accept and Decline', () => {
    state.profile = { ...state.profile, handle: 'night_owl' }
    state.friends = [
      {
        friendshipId: 'fr-1',
        relationship: 'incoming',
        handle: 'zola_dev',
        level: 4,
        streak: 6,
        inSquad: false,
        squadName: null,
        isFocusing: false,
        focusMode: null,
        avatarUrl: null,
        avatarPreset: null,
        createdAt: new Date().toISOString(),
        respondedAt: null,
      },
    ]
    const element = render(<SquadPage />)
    expect(element.textContent).toContain('Friend requests')
    expect(element.textContent).toContain('@zola_dev')
    submit(element, 'Accept')
    expect(state.respondFriendRequest).toHaveBeenCalledWith({
      friendshipId: 'fr-1',
      action: 'accept',
    })
    submit(element, 'Decline')
    expect(state.respondFriendRequest).toHaveBeenCalledWith({
      friendshipId: 'fr-1',
      action: 'decline',
    })
  })
})
