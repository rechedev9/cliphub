import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { studioCount, parseLanguage, studioLanguage, studioText } from './studio-language.ts';
import { SIDEBAR_GROUPS, SIDEBAR_FOOTER_ENTRIES } from './nav-groups.ts';

test('desktop translations cover the rail and preserve each interpolation', () => {
  const dir = new URL('../locales/', import.meta.url);
  const seen = new Set<string>();
  const slots = (text: string): string[] => (text.match(/\{\d+\}/g) ?? []).sort();
  for (const name of readdirSync(dir).filter((file) => file.endsWith('.json'))) {
    const entries: Record<string, string[]> = JSON.parse(readFileSync(new URL(name, dir), 'utf8'));
    for (const [source, translations] of Object.entries(entries)) {
      assert.ok(!seen.has(source), source);
      seen.add(source);
      assert.equal(translations.length, 3, source);
      assert.doesNotMatch(translations[0] + translations[2], /[а-яё]/i, source);
      assert.doesNotMatch(translations[1], /[a-z][а-яё]|[а-яё][a-z]/i, source);
      for (const translation of translations) {
        assert.ok(translation.trim(), source);
        assert.doesNotMatch(translation, /[\u2013\u2014]/u, source);
        assert.deepEqual(slots(translation), slots(source), source);
        assert.doesNotMatch(translation, /[▁⁇�]|@@|847\d/);
        assert.deepEqual((translation.match(/\d+/g) ?? []).sort(), (source.match(/\d+/g) ?? []).sort(), source);
      }
    }
  }
  const labels = [...SIDEBAR_GROUPS.flatMap((group) => [group, ...group.entries]), ...SIDEBAR_FOOTER_ENTRIES];
  for (const { label } of labels) {
    if (!['Short', 'Playbook'].includes(label)) assert.ok(seen.has(label), label);
  }
});

test('unknown languages fall back to Spanish and data stays literal', () => {
  assert.equal(parseLanguage('toString'), 'es');
  assert.equal(parseLanguage('ru'), 'ru');
  const expected = { es: 'Hola', en: 'Hi', ru: 'Привет', pt: 'Olá' }[studioLanguage()];
  assert.equal(studioText('Hola {0}', 'Hi {0}', 'Привет {0}', 'Olá {0}', 'Equipo $& {1}'), expected + ' Equipo $& {1}');
});

test('desktop build translates copy and leaves routes, data and expressions alone', async () => {
  const script = new URL('../scripts/studio-language.mjs', import.meta.url);
  const { default: transform } = await import(script.href);
  const context = {
    resourcePath: 'example.tsx',
    _compilation: {},
    addDependency() {},
    addContextDependency() {},
  };
  const source = [
    "'use client';",
    "const options = { id: 'Equipo', label: 'Equipo', value: 'Equipo' };",
    "const same = input === 'Equipo';",
    "const noun = items.length === 1 ? 'ronda' : 'rondas';",
    "const type = items.length === 1 ? 'single' : 'multi';",
    "const key = getValue('demos');",
    'const item = <a href="/equipos" aria-label="Equipo">{user.name} Guardar</a>;',
    'const page = `Paso ${next()} de ${total}`;',
  ].join('\n');
  const compiled: string = transform.call(context, source);
  assert.ok(compiled.startsWith("'use client';"));
  assert.match(compiled, /id: 'Equipo', label: __studioText\("Equipo","Team","Команда","Equipe"\), value: 'Equipo'/);
  assert.ok(compiled.includes("input === 'Equipo'"));
  assert.ok(compiled.includes('__studioCount((items.length),"ronda")'));
  assert.ok(compiled.includes("items.length === 1 ? 'single' : 'multi'"));
  assert.ok(compiled.includes("getValue('demos')"));
  assert.ok(compiled.includes('href="/equipos" aria-label={__studioText('));
  assert.ok(compiled.includes('{user.name} {__studioText("Guardar","Save"'));
  assert.ok(compiled.includes('"Step {0} of {1}"'));
  const sensitivity = transform.call({ ...context, resourcePath: fileURLToPath(new URL('../components/streams/detected-plays.tsx', import.meta.url)) }, "const label = 'Baja';");
  assert.ok(sensitivity.includes('"Low"'));
  assert.ok(transform.call(context, "const label = 'Baja';").includes('"Kill"'));
  const heading = transform.call(context, '<RecordHeader kind="Partida" />');
  assert.ok(heading.includes('kind={__studioText("Partida","Match","Матч","Partida")}'));
  for (const literal of ['<Filter kind="Partida" />', "studioText('Partida', 'Match', 'Матч', 'Partida')"]) {
    assert.equal(transform.call(context, literal), literal);
  }
  assert.equal(compiled.split('next()').length, 2);
});

test('match and round counts respect the Russian teen exception and other locales', () => {
  assert.deepEqual([0, 1, 2, 5, 11, 12, 21, 22, 111].map((n) => studioCount(n, 'ronda', 'ru')),
    ['раундов', 'раунд', 'раунда', 'раундов', 'раундов', 'раундов', 'раунд', 'раунда', 'раундов']);
  assert.equal(studioCount(21, 'partida', 'en'), 'matches');
  assert.equal(studioCount(2, 'partida', 'es'), 'partidas');
  assert.equal(studioCount(1, 'baja', 'pt'), 'abate');
});
