import { config } from "zod";

// zod normally tests whether it may build code from text. The security policy of the site forbids that, so it must not even try.
// Imported first: the schemas of the core are built as soon as they load.
config({ jitless: true });
