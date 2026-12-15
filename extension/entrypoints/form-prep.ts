import { scanForPrep } from '../lib/form-apply.ts';

// Put into a page the background opened to prepare its form (lib/form-prep.ts). Its result is what executeScript gives;
// `jobpanicPrep` stays in the frame's isolated world for the second call, which presses the button to the form.
export default defineUnlistedScript(() => {
  (globalThis as { jobpanicPrep?: typeof scanForPrep }).jobpanicPrep = scanForPrep;
  return scanForPrep(false);
});
