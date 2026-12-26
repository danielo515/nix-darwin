import { availableParallelism } from "node:os";

/**
 * Playwright workers: 3 from 4 cores, else 1. Playwright's Linux WebKit renders in software and one
 * page keeps up to two cores busy, so on the 2-vCPU GitHub runner 3 workers starved each other
 * (100% CPU, 2-9 s per click) and WebKit tests hit the 30 s timeout; 1 worker passes there.
 */
export const e2eWorkers: number = availableParallelism() >= 4 ? 3 : 1;
