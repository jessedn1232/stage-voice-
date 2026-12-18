export interface ZoomGuideSection {
  id: string;
  title: string;
  intro: string;
  steps: string[];
}

export const ZOOM_GUIDE: ZoomGuideSection[] = [
  {
    id: "speaker",
    title: "You are the speaker on Zoom",
    intro: "Your own voice uses the microphone. Run Vital Voice beside the meeting.",
    steps: [
      "On the same computer, open the Vital Voice host page in Chrome.",
      "Start the room and turn on the microphone. Speak as you normally would.",
      "Copy Zoom chat links and paste the message into the Zoom chat. It contains the /listen/ lobby link and a direct link for each language room.",
      "Attendees open the lobby on their phones and tap a language room, or open their language’s direct link. Then they use earbuds.",
      "They mute Zoom audio — turn the Zoom volume down — so the translation does not overlap.",
    ],
  },
  {
    id: "other-speaker",
    title: "Someone else is speaking on Zoom",
    intro: "Choose Zoom / tab audio on the host page. Chrome shares the meeting into a free on-device speech model. The microphone recognizer cannot hear a browser tab.",
    steps: [
      "Use the Zoom web client in Chrome (zoom.us) on the same computer as the host page.",
      "Choose Zoom / tab audio, then Share Zoom Tab. Pick the Zoom tab and tick Share tab audio.",
      "If that box is off, Vital Voice gets no audio track and will say so. Stopping the share stops translation.",
      "Safari and Firefox cannot share tab audio. This needs Chrome or Edge on a computer.",
      "On Windows you can instead share the entire screen and tick Share system audio, which can hear the Zoom desktop app. Mac screen sharing does not include system audio.",
      "Free virtual cable, if tab audio is not an option: BlackHole on Mac, or VB-Cable on Windows. Set it as the Zoom speaker and as the computer’s input, then use the Microphone source. If the host page shows an input list, pick that cable there.",
    ],
  },
  {
    id: "tips",
    title: "Tips",
    intro: "A short delay is normal. The room does not keep the transcript after you leave.",
    steps: [
      "Translation usually lands about 4–6 seconds after the words. Tab audio can add a little more while the on-device model catches up, and a slower computer adds more.",
      "Use headphones or earbuds. Loudspeakers echo back into the microphone.",
      "Download the transcript before closing the room. It disappears when the session ends.",
      "The first Zoom / tab audio use downloads a free speech model of about 40 MB and keeps it in this browser. No paid API is used. Share the Zoom tab, not this Vital Voice tab, and leave the host tab open.",
    ],
  },
];

export function zoomGuideText(): string {
  return ZOOM_GUIDE.map((section) => [section.title, section.intro, ...section.steps].join("\n")).join("\n");
}
