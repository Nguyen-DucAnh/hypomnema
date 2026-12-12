import { describe, expect, test } from "vitest"

import { boardCards } from "@/features/work/work-state"
import { board, question, run, task } from "@/features/work/fixtures"

import { workerCounts, workerPage, workersByBot } from "./sidebar-workers-state"

const at = (minute: number) => `2026-12-12T10:${String(minute).padStart(2, "0")}:00Z`

describe("a Bot's workers in the sidebar", () => {
  const mine = run("run_a", { bot: "coder", chat_id: "cht_a" })
  const other = run("run_b", { bot: "writer", chat_id: "cht_b" })
  const closed = run("run_c", { bot: "coder", chat_id: "cht_a", status: "finished" })
  const asks = task("t_ask", mine.id, { status: "running", updated_at: at(1) })
  const tasks = [
    task("t_done", closed.id, { status: "succeeded", updated_at: at(9) }),
    task("t_queued", mine.id, { status: "ready", updated_at: at(8) }),
    task("t_run", mine.id, { status: "running", updated_at: at(2) }),
    task("t_failed", mine.id, { status: "failed", updated_at: at(3) }),
    asks,
    task("t_other", other.id, { status: "running" }),
    task("t_nobot", "run_d"),
  ]
  const cards = boardCards(board(tasks, [mine, other, closed, run("run_d")]), [
    question("q_1", asks),
  ])

  // Scenario (issue #2674): the owner unfolds a Bot in the sidebar. Its workers list as the Work board orders its
  // columns: the one asking him first, then the failed one, then the running one before the queued one, then what
  // is done; another Bot's workers and a Run with no Bot are not listed under it.
  test("lists what waits on the owner first and what is done last", () => {
    const byBot = workersByBot(cards)
    expect(byBot.get("coder")?.map((c) => c.task.id)).toEqual([
      "t_ask",
      "t_failed",
      "t_run",
      "t_queued",
      "t_done",
    ])
    expect(byBot.get("writer")?.map((c) => c.task.id)).toEqual(["t_other"])
    expect([...byBot.keys()]).toEqual(["coder", "writer"])
  })

  // Scenario (issue #2674): the Bot's row, folded, counts what waits on the owner, what failed and what runs; a
  // queued or finished worker is not counted.
  test("counts what needs the owner, what failed and what runs", () => {
    expect(workerCounts(workersByBot(cards).get("coder") ?? [])).toEqual({
      needsYou: 1,
      failed: 1,
      running: 1,
    })
  })

  // Scenario (issue #2674): a busy Bot has many workers. The list shows five active ones and the two newest finished
  // ones, then eight more a press of "Show more", as Orca's Bot sidebar caps a chat's workers.
  test("shows five active and two finished workers, then eight more a step", () => {
    const busy = run("run_busy", { bot: "coder", chat_id: "cht_a" })
    const many = [
      ...Array.from({ length: 12 }, (_, i) =>
        task(`r${i}`, busy.id, { status: "running", updated_at: at(30 - i) }),
      ),
      ...Array.from({ length: 4 }, (_, i) =>
        task(`d${i}`, busy.id, { status: "succeeded", updated_at: at(10 - i) }),
      ),
    ]
    const workers = workersByBot(boardCards(board(many, [busy]))).get("coder") ?? []

    const first = workerPage(workers, 0)
    expect(first.shown.map((c) => c.task.id)).toEqual(["r0", "r1", "r2", "r3", "r4", "d0", "d1"])
    expect(first.more).toBe(9)

    const second = workerPage(workers, 1)
    expect(second.shown).toHaveLength(15)
    expect(second.more).toBe(1)

    expect(workerPage(workers, 2)).toMatchObject({ more: 0 })
    expect(workerPage(workers, 2).shown).toHaveLength(16)
  })
})
