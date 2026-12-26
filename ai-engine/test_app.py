import unittest
from app import classify_companion_intent


class TestPythonCompanionNLU(unittest.TestCase):
    def test_friend_greeting_bengali(self):
        res = classify_companion_intent("কেমন আছ বন্ধু?", "দিগিদোস্ত", locale="bn")
        self.assertEqual(res["intent"], "FRIEND_GREETING")
        self.assertEqual(res["language"], "bn")
        self.assertIn("দিগিদোস্ত", res["friendlyReply"])

    def test_greeting_hindi_and_english(self):
        hi_res = classify_companion_intent("नमस्ते दोस्त कैसे हो?", "दिगीदोस्त", locale="hi")
        self.assertEqual(hi_res["intent"], "FRIEND_GREETING")
        self.assertEqual(hi_res["language"], "hi")

        en_res = classify_companion_intent("Hello friend how are you", "Digidoost", locale="en")
        self.assertEqual(en_res["intent"], "FRIEND_GREETING")
        self.assertEqual(en_res["language"], "en")

    def test_emotional_support_bengali(self):
        res = classify_companion_intent("আজ খুব ক্লান্ত লাগছে বন্ধু", "দিগিদোস্ত")
        self.assertEqual(res["intent"], "EMOTIONAL_SUPPORT")
        self.assertIn("জল খান", res["friendlyReply"])

    def test_daily_plan_advice(self):
        res = classify_companion_intent("বলতো আজ কখন খাব আর কখন ঘুমাব?", "দিগিদোস্ত")
        self.assertEqual(res["intent"], "DAILY_PLAN_ADVICE")


if __name__ == "__main__":
    unittest.main()
