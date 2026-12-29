import { parse } from 'libpg-query';

import { Deparser } from '../../src';

const deparse = async (sql: string, newline: string) =>
  Deparser.deparse(await parse(sql), { pretty: true, newline });

describe('pretty output with a custom newline', () => {
  it('uses the configured newline in every clause', async () => {
    const sql = `
      INSERT INTO t (a, b) VALUES (1, 2), (3, 4) ON CONFLICT (a) DO UPDATE SET b = 1, a = 2;
      CREATE TABLE t (a int, CONSTRAINT fk FOREIGN KEY (a) REFERENCES u (a) ON DELETE CASCADE, CHECK (a > 0 AND a < 9));
      SELECT x FROM (VALUES (1, 2), (3, 4)) AS v;
    `;
    const expected = (await deparse(sql, '\n')).replace(/\n/g, '\r\n');
    expect(await deparse(sql, '\r\n')).toBe(expected);
  });

  it('keeps words apart when the newline is empty', async () => {
    const sql = 'CREATE TABLE t (a int, CONSTRAINT a_ok CHECK (a > 0), CONSTRAINT fk FOREIGN KEY (a) REFERENCES u (a))';
    const output = await deparse(sql, '');
    expect(output).toContain('CONSTRAINT a_ok');
    expect(await parse(output)).toBeDefined();
  });
});
