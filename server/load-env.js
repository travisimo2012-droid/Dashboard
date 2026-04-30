// Loads /.env into process.env BEFORE any route file is imported.
// Imported as the first line of index.js so that downstream modules see the
// real values when their top-level constants are evaluated.

import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '..', '.env') });
