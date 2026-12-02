import { recordForms } from '../lib/form-recorder.ts';

// Put into the page by the panel (lib/forms.ts), never by the manifest: without an open panel it is not there.
export default defineUnlistedScript(() => recordForms());
