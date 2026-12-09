import { z } from 'zod';
import type { Dataset } from './dataset.ts';
import { compareTwo, findSetting, listBaselines, listSections, listSettings, uniqueSettings } from './queries.ts';

export interface ToolSpec {
  name: string;
  description: string;
  input: Record<string, z.ZodType>;
  run(d: Dataset, args: Record<string, unknown>): unknown;
}

const baseline = z.string().describe('A baseline id from list_baselines, or its label plus product, such as "CIS Level 1 Windows 11".');
const paging = {
  limit: z.number().int().optional().describe('Rows per page, 1 to 200. Default 50.'),
  cursor: z.string().optional().describe('The nextCursor from the previous page.'),
};

export const tools: ToolSpec[] = [
  {
    name: 'list_baselines',
    description: 'Lists every baseline with its id, label, version, operating system, product and number of settings.',
    input: {},
    run: (d) => listBaselines(d),
  },
  {
    name: 'list_sections',
    description: 'Lists the sections (categories) of one baseline with how many settings each holds.',
    input: { baseline },
    run: (d, a) => listSections(d, a.baseline as string),
  },
  {
    name: 'find_setting',
    description: 'Finds which baselines set a setting and the value each wants. Searches names, sections and setting ids. Paged with cursor.',
    input: { query: z.string().describe('Part of a setting name or id, at least 2 characters.'), ...paging },
    run: (d, a) => findSetting(d, a.query as string, { limit: a.limit as number | undefined, cursor: a.cursor as string | undefined }),
  },
  {
    name: 'list_settings',
    description: 'Lists the settings in one baseline, optionally only one section and its subsections. Paged with cursor.',
    input: { baseline, section: z.string().optional().describe('A section name from list_sections.'), ...paging },
    run: (d, a) =>
      listSettings(d, a.baseline as string, {
        section: a.section as string | undefined,
        limit: a.limit as number | undefined,
        cursor: a.cursor as string | undefined,
      }),
  },
  {
    name: 'compare_baselines',
    description: 'Compares two baselines: settings with different values, settings only in one, and counts. Paged with cursor.',
    input: {
      baseline_a: baseline,
      baseline_b: baseline,
      show: z.enum(['differences', 'same']).optional().describe('differences (default) or same.'),
      ...paging,
    },
    run: (d, a) =>
      compareTwo(d, a.baseline_a as string, a.baseline_b as string, {
        show: a.show as 'differences' | 'same' | undefined,
        limit: a.limit as number | undefined,
        cursor: a.cursor as string | undefined,
      }),
  },
  {
    name: 'unique_settings',
    description: 'Lists settings only this baseline sets, compared with the other baselines for the same product. Paged with cursor.',
    input: { baseline, ...paging },
    run: (d, a) => uniqueSettings(d, a.baseline as string, { limit: a.limit as number | undefined, cursor: a.cursor as string | undefined }),
  },
];

/** Checks the arguments, runs the tool, and turns any failure into an error result with a readable message. */
export function runTool(d: Dataset, name: string, args: unknown): { text: string; isError: boolean } {
  const tool = tools.find((t) => t.name === name);
  if (!tool) return { text: `Unknown tool "${name}".`, isError: true };
  const parsed = z.object(tool.input).safeParse(args ?? {});
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join('.') || 'arguments'}: ${i.message}`).join('; ');
    return { text: `Invalid arguments. ${problems}`, isError: true };
  }
  try {
    return { text: JSON.stringify(tool.run(d, parsed.data)), isError: false };
  } catch (error) {
    return { text: (error as Error).message, isError: true };
  }
}
