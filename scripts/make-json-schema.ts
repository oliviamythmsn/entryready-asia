/**
 * npm run schema
 *
 * Writes JSON Schema files next to the data (data/*.schema.json) from the
 * rules in src/data/schema.ts. Editors like VS Code read them through the
 * "$schema" line at the top of each JSON file, and then underline typos and
 * suggest field names WHILE you type. Run this again after changing schema.ts.
 */
import { writeFileSync } from 'node:fs';
import { z } from 'zod';
import { ChangesFileSchema, DestinationSchema, PassportsFileSchema, ReportsFileSchema } from '../src/data/schema.ts';

const write = (file: string, schema: z.ZodType) => {
  const json = z.toJSONSchema(schema, { unrepresentable: 'any' });
  writeFileSync(file, JSON.stringify(json, null, 2) + '\n');
  console.log(`Wrote ${file}`);
};

write('data/destination.schema.json', DestinationSchema);
write('data/passports.schema.json', PassportsFileSchema);
write('data/changes.schema.json', ChangesFileSchema);
write('data/reports.schema.json', ReportsFileSchema);
