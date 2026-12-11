
import { FixtureTestUtils } from '../../test-utils';
const fixtures = new FixtureTestUtils();

it('misc-identifier_quoting', async () => {
  await fixtures.runFixtureTests([
  "misc/identifier_quoting-1.sql",
  "misc/identifier_quoting-2.sql",
  "misc/identifier_quoting-3.sql",
  "misc/identifier_quoting-4.sql",
  "misc/identifier_quoting-5.sql",
  "misc/identifier_quoting-6.sql",
  "misc/identifier_quoting-7.sql"
]);
});
