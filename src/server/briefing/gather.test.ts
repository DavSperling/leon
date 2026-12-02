import { describe, expect, it } from 'vitest';
import type { SourceInfo } from '@/server/search/types';
import { type BriefingExcerpt, sinceYesterday } from './gather';

const source = (sourceId: string): SourceInfo => ({
  sourceId,
  kind: 'claude_code',
  nature: 'conversation',
  title: sourceId,
  url: null,
  origin: {},
  lastTs: new Date('2026-12-01T17:00:00.000Z'),
});
const turn = (iso: string, text: string): BriefingExcerpt => ({
  role: 'user',
  authorName: null,
  ts: new Date(iso),
  text,
});
// 7 h 40 le 2 décembre à Paris : hier, c'est le 1er décembre à partir de minuit, heure de Paris (23 h UTC le 30).
const NOW = new Date('2026-12-02T06:40:00.000Z');

describe('sinceYesterday', () => {
  it('ne garde que ce qui date d’hier ou d’aujourd’hui à Paris, et retire les sources vidées', () => {
    const material = sinceYesterday(
      {
        project: 'dossier:campagne',
        since: new Date('2026-11-30T06:40:00.000Z'),
        sessions: [
          {
            source: source('reprise'),
            turns: [
              turn('2026-11-12T20:57:00.000Z', 'Mets en place la campagne.'),
              turn('2026-11-30T22:59:00.000Z', 'Le 30 à 23 h 59, heure de Paris.'),
              turn('2026-11-30T23:01:00.000Z', 'Le 1er à 0 h 01, heure de Paris.'),
            ],
          },
          { source: source('ancienne'), turns: [turn('2026-11-29T10:00:00.000Z', 'Vieux.')] },
        ],
        changes: [],
        mentions: [
          {
            source: source('m-old'),
            passageId: 'p1',
            excerpt: turn('2026-11-30T12:00:00.000Z', 'Vieux.'),
          },
          {
            source: source('m-new'),
            passageId: 'p2',
            excerpt: turn('2026-12-02T06:00:00.000Z', 'Neuf.'),
          },
        ],
      },
      NOW,
    );

    expect(material.sessions.map((entry) => entry.source.sourceId)).toEqual(['reprise']);
    expect(material.sessions[0]?.turns.map((entry) => entry.text)).toEqual([
      'Le 1er à 0 h 01, heure de Paris.',
    ]);
    expect(material.mentions.map((entry) => entry.passageId)).toEqual(['p2']);
  });
});
