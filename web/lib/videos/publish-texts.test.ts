import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePublishAssistant, YOUTUBE_STUDIO_URL } from '../api/publish-assistant.ts';
import type { VideoPublication } from '../api/publications.ts';
import type { EditablePublishDraft } from '../publish-draft.ts';
import {
  defaultPublishDraft,
  startingPublishDraft,
  withRecommendationChoice,
} from './publish-texts.ts';

function publication(overrides: Partial<VideoPublication> = {}): VideoPublication {
  return {
    id: 'pub-1',
    jobId: 'job-1',
    variant: 'viral-60-clean',
    revision: 'rev-1',
    segmentId: 'clip-1',
    platform: 'youtube',
    remoteId: '',
    url: '',
    title: '',
    description: '',
    tags: [],
    status: 'draft',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function assistant() {
  const recommendation = {
    title: '4K de Alex en Mirage',
    description: 'Cuatro bajas de Alex en Mirage.',
    keywords: ['Alex', 'Mirage'],
    tags: ['CS2', 'Mirage'],
    score: 92,
    rationale: 'Solo usa hechos del render.',
  };
  return parsePublishAssistant({
    schema_version: '1.0',
    metadata: { title: 'Alex en Mirage', description: 'POV completo.', tags: ['CS2'] },
    recommendations: [
      recommendation,
      { ...recommendation, title: 'Mirage 4K de Alex' },
      { ...recommendation, title: 'POV: Alex consigue 4 bajas' },
    ],
    keywords: ['Alex'],
    tags: ['CS2'],
    schedule: {
      time_zone: 'Europe/Madrid',
      generated_at: '2026-07-12T10:00:00Z',
      days: [
        {
          date: '2026-07-13',
          weekday: 'lunes',
          slots: [
            {
              publish_at: '2026-07-13T18:00:00Z',
              local_time: '20:00',
              source: 'baseline',
              confidence: 0.62,
              score: 0.7,
              rationale: 'Referencia general.',
            },
          ],
        },
      ],
      sources: [],
      caveat: 'Referencia orientativa.',
    },
    trends: { available: false, terms: [], sources: [] },
    studio_url: YOUTUBE_STUDIO_URL,
  });
}

test('the suggested texts fill an untouched draft once the assistant answers', () => {
  const start = { videoTitle: 'Vídeo', savedPublication: null, localDraft: null };
  assert.deepEqual(startingPublishDraft({ ...start, assistant: undefined }), defaultPublishDraft('Vídeo'));
  assert.deepEqual(startingPublishDraft({ ...start, assistant: assistant() }), {
    choice: undefined,
    title: 'Alex en Mirage',
    description: 'POV completo.',
    tagsText: 'CS2',
  });
});

test('saved texts win over the local draft, and both win over the assistant', () => {
  const local: EditablePublishDraft = { choice: undefined, title: 'Local', description: 'Local desc', tagsText: 'uno, dos' };
  const saved = publication({ title: 'Guardado', description: 'Guardado desc', tags: ['a', 'b'] });
  const start = { videoTitle: 'Vídeo', localDraft: local, assistant: assistant() };
  assert.deepEqual(startingPublishDraft({ ...start, savedPublication: saved }), {
    choice: undefined,
    title: 'Guardado',
    description: 'Guardado desc',
    tagsText: 'a, b',
  });
  assert.deepEqual(startingPublishDraft({ ...start, savedPublication: publication() }), local);
});

test('a late assistant success keeps the typed fields and only adjusts the choice', () => {
  const typed: EditablePublishDraft = {
    choice: undefined,
    title: 'Mi título escrito',
    description: 'Mi descripción escrita',
    tagsText: 'mis, etiquetas',
  };
  const result = withRecommendationChoice(typed, assistant());
  assert.equal(result.title, 'Mi título escrito');
  assert.equal(result.description, 'Mi descripción escrita');
  assert.equal(result.tagsText, 'mis, etiquetas');
  assert.equal(result.choice, undefined);
  const matching = withRecommendationChoice({ ...typed, title: '4K de Alex en Mirage' }, assistant());
  assert.equal(matching.choice, '4K de Alex en Mirage');
  const kept = withRecommendationChoice({ ...typed, choice: 'Mirage 4K de Alex' }, assistant());
  assert.equal(kept.choice, 'Mirage 4K de Alex');
});
