import { describe, expect, it, vi } from 'vitest';
import { DateTime } from 'luxon';
import { extractReminderSpokenMessage, parseNaturalReminder } from '../../src/ai/totalReminderParser';

describe('Spoken Voice Reminder Trigger, Exact :00 Minute Snap & Month Duration', () => {
  it('snaps 1:25:24 + 1 minute cleanly to EXACT 1:26:00 (not 1:26:24)', () => {
    vi.useFakeTimers();
    try {
      // 2027-01-02 13:25:24 IST = 07:55:24 UTC
      vi.setSystemTime(new Date('2027-01-02T07:55:24.456Z'));
      const parsed = parseNaturalReminder('এক মিনিট পর অ্যালার্ম দাও, মনে করিয়ে দিও ওষুধ খেতে হবে', 'Asia/Kolkata');
      expect(parsed).not.toBeNull();
      expect(parsed!.hasExplicitReminderMessage).toBe(true);
      expect(parsed!.spokenMessage).toBe('ওষুধ খেতে হবে');

      const scheduled = DateTime.fromISO(parsed!.scheduledAtUtc).setZone('Asia/Kolkata');
      expect(scheduled.hour).toBe(13);
      expect(scheduled.minute).toBe(26);
      expect(scheduled.second).toBe(0);
      expect(scheduled.millisecond).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps legacy "রিমাইন্ডার" trigger and parses 1 month alarm snapping to exact :00 minute', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2027-01-02T07:55:41.000Z'));
      const parsed = parseNaturalReminder(
        'এক মাস পর অ্যালার্ম দিয়ে দাও, রিমাইন্ডার — বিদ্যুৎ বিল জমা দিতে হবে',
        'Asia/Kolkata'
      );
      expect(parsed).not.toBeNull();
      expect(parsed!.hasExplicitReminderMessage).toBe(true);
      expect(parsed!.spokenMessage).toBe('বিদ্যুৎ বিল জমা দিতে হবে');

      const scheduled = DateTime.fromISO(parsed!.scheduledAtUtc).setZone('Asia/Kolkata');
      expect(scheduled.month).toBe(2);
      expect(scheduled.day).toBe(2);
      expect(scheduled.hour).toBe(13);
      expect(scheduled.minute).toBe(25);
      expect(scheduled.second).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('parses English "Reminder", Bengali "স্মরণ করিয়ে দাও", and Hindi "याद दिलाना" triggers accurately', () => {
    const en = parseNaturalReminder('Set alarm in 1 minute, Reminder drink water', 'Asia/Kolkata');
    expect(en?.spokenMessage).toBe('drink water');
    expect(en?.hasExplicitReminderMessage).toBe(true);

    const bnAlt = parseNaturalReminder('এক মিনিট পর অ্যালার্ম দাও, স্মরণ করিয়ে দাও কল করতে হবে', 'Asia/Kolkata');
    expect(bnAlt?.spokenMessage).toBe('কল করতে হবে');
    expect(bnAlt?.hasExplicitReminderMessage).toBe(true);

    const hiSplit = extractReminderSpokenMessage('1 महीने बाद अलार्म लगाओ, याद दिलाना बिजली बिल भरना है');
    expect(hiSplit.explicit).toBe(true);
    expect(hiSplit.spokenMessage).toBe('बिजली बिल भरना है');

    const hi = parseNaturalReminder('1 महीने बाद अलार्म लगाओ, याद दिलाना बिजली बिल भरना है', 'Asia/Kolkata');
    expect(hi?.spokenMessage).toBe('बिजली बिल भरना है');
  });
});
