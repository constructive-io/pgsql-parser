import parser from '@typescript-eslint/parser';

import identifierQuoting from './deparser-identifier-quoting.cjs';

export default [{
  files: ['packages/{deparser,plpgsql-deparser}/src/**/*.ts'],
  languageOptions: { parser },
  linterOptions: { noInlineConfig: true },
  plugins: { deparser: { rules: { 'identifier-quoting': identifierQuoting } } },
  rules: { 'deparser/identifier-quoting': 'error' },
}];
