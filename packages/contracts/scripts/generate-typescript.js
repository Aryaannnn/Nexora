// Turns every JSON Schema in ../schemas into a TypeScript type.
// Run it through `npm run contracts:generate`, which also updates the Python models.
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { compileFromFile } from 'json-schema-to-typescript';

const schemasDir = join(import.meta.dirname, '../schemas');
const outputDir = join(import.meta.dirname, '../src/generated');

await mkdir(outputDir, { recursive: true });

const files = (await readdir(schemasDir)).filter((name) => name.endsWith('.schema.json'));

for (const file of files.sort()) {
  const source = await compileFromFile(join(schemasDir, file), {
    bannerComment: `/* Generated from schemas/${file}. Do not edit by hand. */`,
    maxItems: 1, // Otherwise it writes out every possible length of a short list.
  });
  const outputName = file.replace('.schema.json', '.ts');
  await writeFile(join(outputDir, outputName), source);
  console.log(`generated ${outputName}`);
}
