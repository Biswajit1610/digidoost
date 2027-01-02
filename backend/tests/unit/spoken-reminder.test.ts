import { describe, expect, it } from 'vitest';
import { DateTime } from 'luxon';
import { extractReminderSpokenMessage, parseNaturalReminder } from '../../src/ai/totalReminderParser';

describe('Spoken Voice Reminder Trigger & Month Duration', () => {
  it('keeps 1 minute alarm intact and extracts exact message after "রিমাইন্ডার"', () => {
    const before = DateTime.now().setZone('Asia/Kolkata');
    const parsed = parseNaturalReminder('এক মিনিট পর অ্যালার্ম দাও, রিমাইন্ডার ওষুধ খেতে হবে', 'Asia/Kolkata');
    expect(parsed).not.toBeNull();
    expect(parsed!.hasExplicitReminderMessage).toBe(true);
    expect(parsed!.spokenMessage).toBe('ওষুধ খেতে হবে');
    expect(parsed!.title).toBe('ওষুধ খেতে হবে');

    const scheduled = DateTime.fromISO(parsed!.scheduledAtUtc).setZone('Asia/Kolkata');
    const diffMin = scheduled.diff(before, 'minutes').minutes;
    expect(diffMin).toBeGreaterThan(0.8);
    expect(diffMin).toBeLessThan(1.5);
  });

  it('parses 1 month alarm in Bengali and extracts spoken message after "রিমাইন্ডার"', () => {
    const before = DateTime.now().setZone('Asia/Kolkata');
    const parsed = parseNaturalReminder(
      'এক মাস পর অ্যালার্ম দিয়ে দাও, রিমাইন্ডার — বিদ্যুৎ বিল জমা দিতে হবে',
      'Asia/Kolkata'
    );
    expect(parsed).not.toBeNull();
    expect(parsed!.hasExplicitReminderMessage).toBe(true);
    expect(parsed!.spokenMessage).toBe('বিদ্যুৎ বিল জমা দিতে হবে');

    const scheduled = DateTime.fromISO(parsed!.scheduledAtUtc).setZone('Asia/Kolkata');
    const diffDays = scheduled.diff(before, 'days').days;
    expect(diffDays).toBeGreaterThan(27);
    expect(diffDays).toBeLessThan(32);
  });

  it('parses English and Hindi reminder triggers accurately', () => {
    const en = parseNaturalReminder('Set alarm in 1 minute, reminder drink water', 'Asia/Kolkata');
    expect(en?.spokenMessage).toBe('drink water');
    expect(en?.hasExplicitReminderMessage).toBe(true);

    const hiSplit = extractReminderSpokenMessage('1 महीने बाद अलार्म लगाओ, रिमाइंडर बिजली बिल भरना है');
    expect(hiSplit.explicit).toBe(true);
    expect(hiSplit.spokenMessage).toBe('बिजली बिल भरना है');

    const hi = parseNaturalReminder('1 महीने बाद अलार्म लगाओ, रिमाइंडर बिजली बिल भरना है', 'Asia/Kolkata');
    expect(hi?.spokenMessage).toBe('बिजली बिल भरना है');
  });
});
