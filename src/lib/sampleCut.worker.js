// Background worker for the sampler: builds wavetables from a recording's
// region (lib/sampleCut.js) without stalling the page, and hands the table
// data back without copying it.
import { cutTables } from "./sampleCut.js";

self.onmessage = ({ data }) => {
  const { job, ...request } = data;
  try {
    const result = cutTables(request);
    self.postMessage({ job, ...result }, result.tables.map((table) => table.data.buffer));
  } catch (error) {
    self.postMessage({ job, error: String(error?.message ?? error) });
  }
};
