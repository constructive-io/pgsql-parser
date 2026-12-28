
import { FixtureTestUtils } from '../../test-utils';
const fixtures = new FixtureTestUtils();

it('misc-alter-system-reset', async () => {
  await fixtures.runFixtureTests([
  "misc/alter-system-reset-1.sql",
  "misc/alter-system-reset-2.sql",
  "misc/alter-system-reset-3.sql",
  "misc/alter-system-reset-4.sql"
]);
});
