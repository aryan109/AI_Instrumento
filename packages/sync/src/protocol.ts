/**
 * Offline-first sync protocol (plan X4, ADR-005). Shared by the client engine, the in-memory
 * reference server used by the simulation tests, and the Python API (services/api), which mirrors
 * the same rules.
 *
 * Every synced thing is a document `kind:id`. Its kind decides how concurrent edits merge:
 *   append     practice attempts: write-once, merged as a union, never in conflict
 *   immutable  content-addressed things (an imported song's bytes): write-once, same id = same data
 *   fields     settings: last writer wins **per field**, ordered by a hybrid logical clock
 *   versioned  lessons, arrangements, section edits, lyrics, analysis reviews: a write names the
 *              revision it was based on; if the server moved on, it is a conflict and the user
 *              chooses (mine / theirs / keep both) — never a silent overwrite
 * The server orders changes by its own sequence number, so device clocks never decide order.
 */

export type Policy = 'append' | 'immutable' | 'fields' | 'versioned';

export const POLICIES = {
  attempt: 'append',
  event: 'append',
  song: 'immutable',
  settings: 'fields',
  position: 'fields',
  lesson: 'versioned',
  arrangement: 'versioned',
  sectionEdits: 'versioned',
  lyrics: 'versioned',
  analysisReview: 'versioned',
  mediaEdits: 'versioned',
} as const satisfies Record<string, Policy>;

export type Kind = keyof typeof POLICIES;
export const KINDS = Object.keys(POLICIES) as Kind[];
export const policyOf = (k: Kind): Policy => POLICIES[k];

/** hybrid logical clock stamp, comparable as a string: zero-padded physical ms, counter, client */
export type Hlc = string;

export interface FieldValue {
  v: unknown;
  hlc: Hlc;
}

export interface Op {
  /** unique per write; the server applies an op once, however often it is sent */
  opId: string;
  kind: Kind;
  id: string;
  /** versioned: the revision this write was based on (0 = new) */
  baseRev?: number;
  /**
   * versioned: the op this write follows, when that op was sent but not yet acknowledged; the
   * server accepts the write if that op made the document's current revision (it was our own)
   */
  baseOp?: string;
  /** client only: the op has been sent at least once (it may already be applied) */
  sent?: boolean;
  /** append / immutable / versioned */
  data?: unknown;
  deleted?: boolean;
  /** fields: the fields written, each with its clock stamp */
  fields?: Record<string, FieldValue>;
}

export type OpResult =
  | { opId: string; status: 'accepted'; rev: number }
  | { opId: string; status: 'duplicate'; rev: number }
  | { opId: string; status: 'conflict'; server: ServerDoc };

export interface ServerDoc {
  kind: Kind;
  id: string;
  rev: number;
  /** server sequence number of the last change */
  seq: number;
  data?: unknown;
  deleted?: boolean;
  fields?: Record<string, FieldValue>;
  /** the op that made this revision */
  lastOp?: string;
}

export interface PullResult {
  changes: ServerDoc[];
  cursor: number;
  more: boolean;
}

export interface Transport {
  push(ops: Op[]): Promise<OpResult[]>;
  pull(cursor: number, limit: number): Promise<PullResult>;
}

export const docKey = (kind: string, id: string) => `${kind}:${id}`;
