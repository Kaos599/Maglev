// App entry. The watch task must be defined in the global scope, before the router starts, so Android can run it
// in a background (headless) JS run where no screen is ever rendered. docs/contracts-0.19/watch.md section 2.
// The startup marks use require() so each one runs between the steps; import statements are hoisted above any code.
// perfMarks goes first so its start time is the earliest the app can measure (see utils/perfMarks.ts).
const { perfMark } = require('./utils/perfMarks') as typeof import('./utils/perfMarks');

perfMark('entry start');
require('./utils/watch/task');
perfMark('entry: watch task module evaluated');
require('expo-router/entry');
perfMark('entry: expo-router/entry evaluated');
