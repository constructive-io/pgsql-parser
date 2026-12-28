
import { FixtureTestUtils } from '../../test-utils';
const fixtures = new FixtureTestUtils();

it('misc-ast-value-validation', async () => {
  await fixtures.runFixtureTests([
  "misc/ast-value-validation-1.sql",
  "misc/ast-value-validation-2.sql",
  "misc/ast-value-validation-3.sql",
  "misc/ast-value-validation-4.sql",
  "misc/ast-value-validation-5.sql",
  "misc/ast-value-validation-6.sql",
  "misc/ast-value-validation-7.sql",
  "misc/ast-value-validation-8.sql",
  "misc/ast-value-validation-9.sql",
  "misc/ast-value-validation-10.sql",
  "misc/ast-value-validation-11.sql",
  "misc/ast-value-validation-12.sql",
  "misc/ast-value-validation-13.sql",
  "misc/ast-value-validation-14.sql",
  "misc/ast-value-validation-15.sql",
  "misc/ast-value-validation-16.sql",
  "misc/ast-value-validation-17.sql",
  "misc/ast-value-validation-18.sql"
]);
});
