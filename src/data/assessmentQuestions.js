const question = (id, label, choices, deductions, hint = "") => ({
  id,
  label,
  choices,
  deductions,
  hint,
});
export const basicQuestions = [
  question(
    "calls",
    "Are you able to make and receive calls?",
    ["Yes", "No"],
    [0, 4],
    "Check your device for cellular network connectivity issues.",
  ),
  question(
    "touch",
    "Is your device's touch screen working properly?",
    ["Yes", "No"],
    [0, 4],
    "Check the touch screen functionality of your phone.",
  ),
  question(
    "original",
    "Is your phone's screen original?",
    ["Yes", "No"],
    [0, 4],
    'Pick "Yes" if screen was never changed or was changed by Authorized Service Center. Pick "No" if screen was changed at local shop.',
  ),
];
export const defects = [
  ["glass", "Broken/scratch on device screen", 14],
  ["display", "Dead Spot/Visible line and Discoloration on screen", 0],
  ["body", "Scratch/Dent on device body", 6],
  ["panel", "Device panel missing/broken", 12],
];
export const details = [
  question(
    "spots",
    "1. Dead Pixels/Spots on Screen",
    [
      "Large/ heavy visible spots on screen",
      "3 or more minor spots on screen",
      "1-2 minor spots on screen",
      "No spots on screen",
    ],
    [5, 3, 2, 0],
    "Check your device's screen for visible spots",
  ),
  question(
    "lines",
    "2. Visible Lines on Screen",
    [
      "Visible line(s) on display",
      "Display faded along edges",
      "No line(s) on Display",
    ],
    [5, 3, 0],
    "Check your device's screen for visible lines",
  ),
  question(
    "discoloration",
    "3. Discoloration on Screen",
    ["Major Discoloration", "Minor Discoloration", "No Discoloration"],
    [5, 2, 0],
    "Check your device's screen for discoloration",
  ),
];
export const functions = [
  ["front", "Front Camera not working"],
  ["rear", "Back Camera not working"],
  ["volume", "Volume Button not working"],
  ["fingerprint", "Finger Touch not working"],
  ["wifi", "WiFi not working"],
  ["battery", "Battery Faulty"],
  ["speaker", "Speaker Faulty"],
  ["power", "Power Button not working"],
  ["port", "Charging Port not working"],
  ["face", "Face Sensor not working"],
  ["silent", "Silent Button not working"],
  ["receiver", "Audio Receiver not working"],
  ["cameraGlass", "Camera Glass Broken"],
  ["bluetooth", "Bluetooth not working"],
  ["vibrator", "Vibrator is not working"],
  ["mic", "Microphone not working"],
  ["proximity", "Proximity Sensor not working"],
];
export const accessories = [
  ["charger", "Original Charger of Device"],
  ["box", "Original Box with same IMEI"],
];
const multi = (items, available = false) =>
  items.map(([id, label, deduction = 4]) =>
    question(id, label, ["Yes", "No"], available ? [0, 1] : [deduction, 0]),
  );
export function getAssessmentQuestions(_model, answers = {}) {
  return [
    { id: "basic", title: "Device Details", questions: basicQuestions },
    { id: "defects", title: "Screen Condition", questions: multi(defects) },
    ...(answers.display === "Yes"
      ? [{ id: "screen", title: "Screen Condition", questions: details }]
      : []),
    {
      id: "functions",
      title: "Functional Condition",
      questions: multi(functions),
    },
    {
      id: "accessories",
      title: "Accessories",
      questions: multi(accessories, true),
    },
  ];
}
