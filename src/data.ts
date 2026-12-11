// Everything the page shows comes from these files, written by pipeline/run.py
// (and data/ai/mcp-session.json by scripts/record-session.ts). Nothing is typed in by hand.
import headlineJson from '../data/headline.json'
import reconJson from '../data/reconciliation.json'
import workbookJson from '../data/mock_workbook.json'
import mappingJson from '../data/ai/profile_mapping.json'
import mappingVerdictsJson from '../data/ai/profile_mapping_verdicts.json'
import testsVerdictsJson from '../data/ai/proposed_tests_verdicts.json'
import extractionVerdictsJson from '../data/ai/extraction_verdicts.json'
import revisionJson from '../data/revision.json'
import contractJson from '../data/contract_docs.json'
import { mutants as testMutants, summary as testSummary } from '../data/test_results.json'
import pipelineTestsJson from '../data/pipeline_test_results.json'
import sessionJson from '../data/ai/mcp-session.json'
import deltaJson from '../data/delta_commit.json'

export type Chip = 'match' | 'definition difference' | 'timing difference' | 'unit error' | 'unexplained'

export interface Trace {
  workbook_cell: { cell: string; row_label: string; column_label: string; formula: string | null; value: number }
  transform: { claimed_coordinate: Record<string, string>; how_claimed: string; sql: string; engine: string }
  delta: { table: string; version: number; rows: { role: string; csv_line: number }[] }
  statcan: { table: string; file: string; zip: string; rows: { role: string; vector: string; coordinate: string; csv_line: number; text: string }[] }
  daily: { release_date: string; url: string; kind: string; id: string; label: string; text: string; agrees_with_today: boolean; note?: string }[]
}

export interface Figure {
  figure_id: string
  workbook_value: number
  trusted_value: number | null
  difference: number | null
  unit: 'CAD thousands' | 'ratio'
  chip: Chip
  explained_by: string | null
  fit: 'exact' | 'within precision' | 'within tolerance' | null
  ties: string[]
  sentence: string
  candidates: { hypothesis: string; chip: string; expected: number; precision: number; reads_input_as: string; source: string; difference: number; fit: string | null; csv_lines: number[] }[]
  trace: Trace
}

export const headline = headlineJson
export const figures = reconJson.figures as unknown as Figure[]
export const chipCounts = reconJson.chip_counts as Record<Chip, number>
export const workbook = workbookJson
export const mapping = mappingJson
export const mappingVerdicts = mappingVerdictsJson
export const testsVerdicts = testsVerdictsJson
export const extraction = extractionVerdictsJson
export const revision = revisionJson
export const contract = contractJson
export const testResults = { mutants: testMutants, summary: testSummary }
export const pipelineTests = pipelineTestsJson
export const session = sessionJson
export const delta = deltaJson

export const MODEL = mapping.model_requested
export const CLI = mapping.cli.replace(' (Claude Code)', '')
export const REPO = 'https://github.com/PohTeyToe/nexaminds-demo'
export const ACTIONS = `${REPO}/actions/workflows/ci.yml`
