import crypto from 'node:crypto';
import { db } from './connection.ts';

function generateMasterKey(): string {
  const part1 = crypto.randomBytes(2).toString('hex').toUpperCase();
  const part2 = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `GHU-${part1}-${part2}`;
}

export function seedInitialData(): void {
  const recoveryRow = db.prepare('SELECT master_key FROM auth_recovery WHERE id = 1').get() as
    | { master_key: string }
    | undefined;
  if (!recoveryRow) {
    db.prepare('INSERT INTO auth_recovery (id, master_key) VALUES (1, ?)').run(generateMasterKey());
  }

  const settingsCount = Number((db.prepare('SELECT COUNT(*) AS cnt FROM library_settings').get() as { cnt: number }).cnt);
  if (settingsCount === 0) {
    const insertSetting = db.prepare('INSERT INTO library_settings (key, value) VALUES (?, ?)');
    insertSetting.run('library_name', 'کتابخانه مرکزی پوهنتون غرجستان');
    insertSetting.run('daily_fine_afn', '20');
    insertSetting.run('max_loan_days', '14');
    insertSetting.run('reservation_hold_hours', '48');
  }
}
