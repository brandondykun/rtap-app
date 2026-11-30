// Runs in each test file once the test framework is ready.
//
// Waits sized for a loaded machine: the full suite runs many files at once, and opening a test database (PowerSync
// on SQLite, with a worker thread) can then take seconds. findBy and waitFor poll and return as soon as they succeed, and
// a test ends when it ends, so a passing test is no slower; only a failing one takes longer to report. With the
// defaults (1 s for findBy/waitFor, 5 s per test, see package.json) tests failed at random under load.
import { configure } from '@testing-library/react-native';

configure({ asyncUtilTimeout: 5000 });
