
import { FixtureTestUtils } from '../../test-utils';
const fixtures = new FixtureTestUtils();

it('misc-operator-class-family-names', async () => {
  await fixtures.runFixtureTests([
  "misc/operator-class-family-names-1.sql",
  "misc/operator-class-family-names-2.sql",
  "misc/operator-class-family-names-3.sql",
  "misc/operator-class-family-names-4.sql",
  "misc/operator-class-family-names-5.sql",
  "misc/operator-class-family-names-6.sql",
  "misc/operator-class-family-names-7.sql",
  "misc/operator-class-family-names-8.sql",
  "misc/operator-class-family-names-9.sql"
]);
});
