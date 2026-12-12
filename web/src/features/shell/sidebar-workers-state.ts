import type { Card } from "@/features/work/work-state"

// A Bot's workers as its sidebar row lists them (issue #2674), after Orca's Bot sidebar (MIT, Copyright (c) 2026
// Lovecast Inc., https://github.com/stablyai/orca; src/shared/bots/bot-chat-tree.ts CHAT_TREE_CAPS and
// bot-sidebar-workspaces.ts countLiveBotWorkspaces): the work of the Bot's Runs, what waits on the owner first, then
// what failed, then what works or waits for a machine, then what is done; a few of each are shown, and "Show more"
// adds a step at a time.

// How many active workers (needs you, failed, working, queued) and finished ones the first page shows, and how many
// each "Show more" adds (Orca CHAT_TREE_CAPS: runningShown 5, finishedShown 2, step 8).
export const SIDEBAR_WORKER_CAPS = { active: 5, finished: 2, step: 8 } as const

const rank: Record<Card["column"], number> = { you: 0, failed: 1, work: 2, done: 3 }

const changed = (card: Card) => Date.parse(card.task.updated_at)

// order is the column order of the Work board (work-state.ts columnOf); in "work", a running worker before a queued
// one; inside each, the most recently changed first.
function order(a: Card, b: Card): number {
  return (
    rank[a.column] - rank[b.column] ||
    Number(a.queued) - Number(b.queued) ||
    changed(b) - changed(a)
  )
}

// workersByBot groups the cards by the Bot of their Run, each in the sidebar's order; a Run with no Bot lists nowhere.
export function workersByBot(cards: readonly Card[]): Map<string, Card[]> {
  const byBot = new Map<string, Card[]>()
  for (const card of cards) {
    const bot = card.run.bot
    if (!bot) continue
    const list = byBot.get(bot)
    if (list) list.push(card)
    else byBot.set(bot, [card])
  }
  for (const list of byBot.values()) list.sort(order)

  return byBot
}

export type WorkerCounts = { needsYou: number; failed: number; running: number }

// workerCounts is what a Bot's row says of its workers while they are folded: how many wait on the owner, failed or
// run (Orca countLiveBotWorkspaces: permission, failed, working).
export function workerCounts(workers: readonly Card[]): WorkerCounts {
  const counts: WorkerCounts = { needsYou: 0, failed: 0, running: 0 }
  for (const card of workers) {
    if (card.column === "you") counts.needsYou += 1
    else if (card.column === "failed") counts.failed += 1
    else if (card.column === "work" && card.task.status === "running") counts.running += 1
  }

  return counts
}

// foldRoom is the room line 2 of a Bot's row leaves for its fold, by how many counts the fold shows (static classes,
// for the shadcn lint).
export const foldRoom = ["pe-6", "pe-12", "pe-18", "pe-24"] as const

export type WorkerPage = { shown: Card[]; more: number }

// workerPage is what the list shows after steps presses of "Show more": first up to five active workers and the two
// newest finished ones (Orca chatsTabWorkers), then eight more a step, in order; more is how many are left.
export function workerPage(workers: readonly Card[], steps: number): WorkerPage {
  const active = workers.filter((card) => card.column !== "done")
  const finished = workers.filter((card) => card.column === "done")
  const first =
    Math.min(active.length, SIDEBAR_WORKER_CAPS.active) +
    Math.min(finished.length, SIDEBAR_WORKER_CAPS.finished)
  const shown =
    steps === 0
      ? [
          ...active.slice(0, SIDEBAR_WORKER_CAPS.active),
          ...finished.slice(0, SIDEBAR_WORKER_CAPS.finished),
        ]
      : workers.slice(0, first + steps * SIDEBAR_WORKER_CAPS.step)

  return { shown, more: workers.length - shown.length }
}
