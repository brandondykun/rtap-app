import assert from 'node:assert/strict';
import { test } from 'node:test';

import { bareLaunches, bareTaps, expectsTyped, panelTaps } from './check-taps.mjs';

test('a tap whose next step waits for its result is reported', () => {
  const yaml = '- tapOn: "Save"\n- extendedWaitUntil:\n    visible: "Saved"\n    timeout: 10000\n';
  assert.deepEqual(bareTaps(yaml), [{ line: 1, tap: '"Save"' }]);
});

test('also when the wait is for an id, or for something to go, and with comments between', () => {
  const yaml = [
    '  - tapOn: "Close"',
    '  # the sheet goes',
    '  - extendedWaitUntil:',
    '      notVisible:',
    '        id: "team-sheet"',
    '      timeout: 5000',
  ].join('\n');
  assert.deepEqual(bareTaps(yaml), [{ line: 1, tap: '"Close"' }]);
});

test('an optional wait (a check that may not come) and a tap with no wait after it are not reported', () => {
  const yaml = [
    '- tapOn: "Zoom in"',
    '- tapOn: "Save"',
    '- extendedWaitUntil:',
    '    visible: "Saved"',
    '    timeout: 3000',
    '    optional: true',
  ].join('\n');
  assert.deepEqual(bareTaps(yaml), []);
});

test('taps through tap-until are not reported', () => {
  const yaml = '- runFlow: {file: ../subflows/tap-until.yaml, env: {TAP: "Save", EXPECT: "Saved"}}\n';
  assert.deepEqual(bareTaps(yaml), []);
});

test('a tap marked no-retry, with its reason, is not reported', () => {
  const yaml = [
    '# no-retry: the row only centers the map, and the',
    '# menu was already open.',
    '- tapOn: "Row"',
    '- extendedWaitUntil:',
    '    visible: "56H.*"',
    '    timeout: 10000',
  ].join('\n');
  assert.deepEqual(bareTaps(yaml), []);
});

test('a launch followed by a wait for the first screen, not through launched.yaml, is reported', () => {
  const yaml = [
    '- launchApp:',
    '    stopApp: true',
    '- extendedWaitUntil:',
    '    visible:',
    '      id: "missions-screen"',
    '    timeout: 30000',
    '- launchApp',
    '- runFlow: {file: ../subflows/launched.yaml, env: {EXPECT_ID: "missions-screen"}}',
  ].join('\n');
  assert.deepEqual(bareLaunches(yaml), [{ line: 1 }]);
});

test('a tap told by more than its text (below, an id, a point) is reported too, with its first line', () => {
  const yaml = [
    '- tapOn:',
    '    text: "Set"',
    '    below:',
    '      id: "manual-location-grid-row"',
    '- extendedWaitUntil:',
    '    visible:',
    '      id: "gps-manual"',
    '    timeout: 10000',
    '- tapOn: {id: "plan-chip"}',
    '- extendedWaitUntil:',
    '    visible: "Plan"',
    '    timeout: 10000',
  ].join('\n');
  assert.deepEqual(bareTaps(yaml), [
    { line: 1, tap: 'text: "Set" below: id: "manual-location-grid-row"' },
    { line: 9, tap: '{id: "plan-chip"}' },
  ]);
});

test('a tap after typing that waits for the typed text is reported (the form still shows it)', () => {
  const yaml = [
    '- runFlow:',
    '    file: type.yaml',
    '    env:',
    '      TEXT: "${NAME}"',
    '- runFlow: hide-keyboard.yaml',
    '- runFlow: {file: tap-until.yaml, env: {TAP: "Add", EXPECT: "${NAME}(, .*)?"}}',
    '- inputText: "Maestro Alpha"',
    '- runFlow: {file: tap-until.yaml, env: {TAP: "Create", EXPECT: "(Open )?Maestro Alpha"}}',
  ].join('\n');
  assert.deepEqual(expectsTyped(yaml), [
    { line: 6, expect: '${NAME}(, .*)?' },
    { line: 8, expect: '(Open )?Maestro Alpha' },
  ]);
});

test('waiting for the typed text after taps inside the form is still reported; after the form went, it says so', () => {
  const yaml = [
    '- inputText: "Maestro Alpha"',
    '- runFlow: {file: tap-until.yaml, env: {TAP: "Point type", EXPECT: "Pick a type"}}',
    '- runFlow: {file: tap-until.yaml, env: {TAP: "Create", EXPECT: "(Open )?Maestro Alpha"}}',
    '- runFlow: {file: tap-until-gone.yaml, env: {TAP: "Create", GONE: "Mission name"}}',
    '# typed-ok: the form went above; the name now shows only in the list.',
    '- runFlow: {file: tap-until.yaml, env: {TAP: "Open", EXPECT: "(Open )?Maestro Alpha"}}',
  ].join('\n');
  assert.deepEqual(expectsTyped(yaml), [{ line: 3, expect: '(Open )?Maestro Alpha' }]);
});

test('a TEAM, LAYERS or Activity tap that waits for what the panel lists, not the panel, is reported', () => {
  const yaml = [
    '- runFlow: {file: ../subflows/tap-until.yaml, env: {TAP: "TEAM", EXPECT: "SEAT.*, Not sharing their location"}}',
    '- runFlow: {file: ../subflows/tap-until.yaml, env: {TAP: "LAYERS", EXPECT_ID: "menu-panel-header"}}',
    '- runFlow: {file: ../subflows/tap-until.yaml, env: {TAP: "Activity.*", EXPECT: "MAESTRO NEW left the mission", TIMEOUT: "30000"}}',
    '- runFlow: {file: ../subflows/tap-until.yaml, env: {TAP: "Show all", EXPECT: "Hide MAESTRO ARTY"}}',
  ].join('\n');
  assert.deepEqual(panelTaps(yaml), [
    { line: 1, tap: 'TEAM' },
    { line: 3, tap: 'Activity.*' },
  ]);
});

test('a tap whose next step taps what it opens, through tap-until or tap-until-gone, is reported', () => {
  const yaml = [
    '- tapOn: "UNIT"',
    '- runFlow: {file: ../subflows/tap-until.yaml, env: {TAP: "Add at center", EXPECT: "ADD UNIT"}}',
    '- tapOn: "Menu"',
    '# the menu opens',
    '- runFlow:',
    '    file: ../subflows/tap-until-gone.yaml',
    '    env:',
    '      TAP: "Close"',
    '- tapOn: "Zoom in"',
    '- runFlow: ../subflows/hide-keyboard.yaml',
    '- runFlow: {file: ../subflows/tap-until.yaml, env: {TAP: "Close", EXPECT: "LAYERS"}}',
  ].join('\n');
  assert.deepEqual(bareTaps(yaml), [
    { line: 1, tap: '"UNIT"' },
    { line: 3, tap: '"Menu"' },
  ]);
});
