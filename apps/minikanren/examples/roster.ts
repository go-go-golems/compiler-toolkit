import { readFileSync } from 'node:fs';
import { both, call, v } from '../src/index.ts';
import type { Goal, Query, Relation } from '../src/index.ts';

export interface Calendar {
  staff: { id: string; skills: string[]; off: number[] }[];
  week: string[];
  weeks: number;
  restDays: number;
}
export const calendar: Calendar = JSON.parse(readFileSync(new URL('./on-call.json', import.meta.url), 'utf8'));

// One symbol per engineer and service. One-based day numbers match the leave calendar.
// Reuse the same three physical tables across all duty slots and rest checks.
export function roster({ staff, week, restDays }: Calendar, days: number): Query {
  const names = Array.from({ length: days }, (_, i) => 'day' + (i + 1));
  const ids = staff.map(p => p.id);
  const relations = new Map<string, Relation>([
    ['qualified', {
      params: ['service', 'engineer'],
      rows: staff.flatMap(p => p.skills.map(skill => [skill, p.id])),
    }],
    ['available', {
      params: ['day', 'engineer'],
      rows: names.flatMap((_, i) => staff.filter(p => !p.off.includes(i + 1)).map(p => [BigInt(i + 1), p.id])),
    }],
    ['distinct', {
      params: ['today', 'previous'],
      rows: ids.flatMap(x => ids.filter(y => y !== x).map(y => [x, y])),
    }],
    ['assign', {
      params: ['day', 'service', 'person'],
      body: both(call('qualified', v('service'), v('person')), call('available', v('day'), v('person'))),
    }],
  ]);
  const goals: Goal[] = [];
  for (let i = 0; i < days; ++i) {
    const person = v(names[i]);
    goals.push(call('assign', BigInt(i + 1), week[i % week.length], person));
    for (let j = Math.max(0, i - restDays); j < i; ++j) goals.push(call('distinct', person, v(names[j])));
  }
  return { names, relations, body: both(...goals) };
}
