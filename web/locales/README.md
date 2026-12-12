# Studio languages

Spanish is the source language. Each JSON entry maps the exact UI string to English, Russian and Portuguese, in that order. Keep the files sorted and below 1,000 lines. A missing entry leaves the Spanish text intact.

For a template literal, use numbered placeholders in expression order, starting at `{0}`. Each translation must use the same placeholders exactly once per occurrence. Use a complete sentence when the word order depends on the language. JSX text uses trimmed lines joined with spaces. Put language-specific Markdown for the publishing guide in `web/content/`.

The desktop webpack build uses `scripts/studio-language.mjs` to insert calls to `studioText` for matching literals. Keep protocol values, route segments, class names and user-entered text out of the catalogs. Use `context.json` for file-specific meanings, with keys like `components/streams/detected-plays.tsx::Baja`. If a label also occurs as data in the same file, call `studioText` directly and keep the key out of the catalogs. Check the compiled result when introducing a new JSX property. The web edition skips the loader.

The loader recognizes exact pairs like `n === 1 ? 'ronda' : 'rondas'` from `lib/studio-counts.json`. Each Spanish singular maps to its Spanish plural, English singular and plural, Russian one, few and many forms, then Portuguese singular and plural. Use `studioCount` directly for computed integer counts. Test Russian counts ending in 1, 2 and 5 and the exceptions from 11 to 14.

Electron reads the language from the Studio profile at startup and supplies it to the standalone server. The renderer reads the initial HTML language before evaluating module-level labels. Restart Studio after changing the preference. No translation service or model is needed at runtime.

Initial drafts used Argos Translate packages for Spanish to English, English to Russian and English or Spanish to Portuguese, followed by terminology and UI edits. Model credits include OPUS-MT by Jörg Tiedemann and Santhosh Thottingal (EAMT 2020, CC BY 4.0) and the English–Russian package by Aleksey Kutashov.

The subsequent linguistic review used Qwen3.5-9B locally with source file context, followed by targeted corrections to CS2 terminology, statistics, grammar and match summaries.
