import {
  aiLog,
  inventory,
  money,
  notify,
  onClientCallback,
  provideExport,
  registerExport,
} from "@aicore8/lib/server";
import { fail, readFinite, readId, readInt } from "@aicore8/lib/shared";
import type { MoneyRef } from "@aicore8/shared";
import { Locale } from "common";
import { EVENTS, type GroupType } from "common/boss";
import { bossAt, core, gradeOf, pointArg } from "./boss";

/**
 * Bonus: a boss pays an online member of the group from the group account into the member's bank (one
 * `money.transfer`). Boss stash: one stash per job, opened from the boss menu after the boss check. Ideas from
 * kora_management (bonus, boss stash; GPL-3.0).
 */
onClientCallback(
  EVENTS.bonus,
  {
    args: ([id, target, amount]) => {
      const point = pointArg(id);
      const who = readId(target);
      const value = readInt(amount, 1, 10_000_000);
      return point === null || who === null || value === null
        ? null
        : ([point, who, value] as const);
    },
    lock: true,
  },
  (source, id, target, amount) => {
    const boss = bossAt(source, id);
    if (!boss) return fail("BOSS_ERR_DENIED");
    const { point } = boss;
    if (target === source) return fail("BOSS_ERR_SELF");
    if (gradeOf(target, point) === null) return fail("BOSS_ERR_TARGET");
    const group: MoneyRef = {
      owner: point.type,
      id: point.owner,
      account: "bank",
    };
    if (
      !money.transfer(
        group,
        { source: target, account: "bank" },
        amount,
        `society:${point.owner}:bonus`,
      )
    )
      return fail("BOSS_ERR_MONEY");
    notify(
      target,
      Locale("BOSS_BONUS_GOT", amount, point.label),
      "success",
      8000,
    );
    aiLog("management", `bonus $${amount} from ${point.type}:${point.owner}`, {
      source,
      target,
      metadata: { amount },
    });
    return { ok: true };
  },
);

const registered = new Set<string>();
onClientCallback(
  EVENTS.stash,
  {
    args: ([id]) => (pointArg(id) === null ? null : [id as string]),
    lock: true,
  },
  (source, id) => {
    const boss = bossAt(source, id);
    if (!boss) return fail("BOSS_ERR_DENIED");
    // Stashes take a job list only: a gang stash could not be kept to the gang by the inventory itself.
    if (boss.point.type !== "job") return fail("BOSS_ERR_NO_STASH");
    // Only at a boss point: a menu another script opened has no place, and the stash would be storage anywhere.
    if (boss.point.radius === 0) return fail("BOSS_ERR_STASH_FAR");
    const name = `boss_${boss.point.owner}`;
    if (!registered.has(name)) {
      inventory.registerStash(name, boss.point.label, 50, 200_000, [
        boss.point.owner,
      ]);
      registered.add(name);
    }
    return inventory.openInventory(source, name)
      ? { ok: true }
      : fail("BOSS_ERR_NO_STASH");
  },
);

/** qb-management's account exports for QB scripts: an account is a job (or gang) name, money is its shared bank. */
const add = (type: GroupType, name: unknown, amount: unknown) =>
  typeof name === "string" &&
  (readFinite(amount) ?? 0) > 0 &&
  core.AddSharedMoney(type, name, "bank", amount as number, "qb-management");
const remove = (type: GroupType, name: unknown, amount: unknown) =>
  typeof name === "string" &&
  (readFinite(amount) ?? 0) > 0 &&
  core.RemoveSharedMoney(type, name, "bank", amount as number, "qb-management");
const balance = (type: GroupType, name: unknown) =>
  typeof name === "string" ? (core.GetSharedMoney(type, name, "bank") ?? 0) : 0;

const exportsByName: Record<string, (...args: unknown[]) => unknown> = {
  GetAccount: (name) => balance("job", name),
  AddMoney: (name, amount) => add("job", name, amount),
  RemoveMoney: (name, amount) => remove("job", name, amount),
  GetGangAccount: (name) => balance("gang", name),
  AddGangMoney: (name, amount) => add("gang", name, amount),
  RemoveGangMoney: (name, amount) => remove("gang", name, amount),
};
for (const [name, fn] of Object.entries(exportsByName)) {
  registerExport(name, fn);
  provideExport("qb-management", name, fn);
}
