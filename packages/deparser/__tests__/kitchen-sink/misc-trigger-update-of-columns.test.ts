
import { FixtureTestUtils } from '../../test-utils';
const fixtures = new FixtureTestUtils();

it('misc-trigger-update-of-columns', async () => {
  await fixtures.runFixtureTests([
  "misc/trigger-update-of-columns-1.sql",
  "misc/trigger-update-of-columns-2.sql",
  "misc/trigger-update-of-columns-3.sql"
]);
});
