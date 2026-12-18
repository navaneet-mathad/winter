import { createContext, useContext, useState } from 'react'

const STRINGS = {
  en: {
    tagline: 'No one should freeze tonight.',
    navReport: 'Report',
    navRisk: 'Risk map',
    navVolunteer: 'Volunteer',
    inCity: 'in {city}',
    intro: 'See someone sleeping out in the cold? Report it in 20 seconds. Volunteers get them to the nearest night shelter with a free bed.',
    reportCta: 'Report someone in the cold',
    riskCta: "Tonight's risk map",
    volunteerCta: "I'm a volunteer",
    myReports: 'Your recent reports',
    privacy: 'No login. Faces in photos are blurred automatically. Photos are deleted after 7 days.',
    coldWave: 'Cold wave',
    coldWaveOn: 'Cold-wave alert: it is {t}°C in {city}. People sleeping outside are at serious risk tonight.',
    reported: 'reported (24h)',
    sheltered: 'reached a shelter',
    onTheWay: 'volunteer on the way',
    freeBeds: 'free beds right now',
    reportTitle: 'Report a person in the cold',
    step1: 'Where are they?',
    locating: 'Finding your location…',
    locationOk: 'Location found. Drag the pin if needed.',
    locationFail: 'Could not get your location. Tap the map to place the pin.',
    step2: 'Photo (optional)',
    takePhoto: 'Take photo',
    retake: 'Retake',
    step3: 'Tell us (speak or type)',
    speak: 'Tap to record your voice',
    recording: 'Recording… tap to stop',
    voiceAdded: 'Voice note added',
    removeVoice: 'Remove',
    notePlaceholder: 'e.g. Old man under the flyover, no blanket, shivering',
    voiceHint: 'You can speak in Hindi, English, Tamil or Telugu.',
    submit: 'Send report',
    sending: 'Sending…',
    needSomething: 'Add a photo, a voice note or a few words.',
    trackTitle: 'Thank you. Help is being arranged.',
    trackKeep: 'Keep this page open or bookmark it to follow progress.',
    s_open: 'Report received',
    s_triaged: 'AI checked urgency & nearest shelter',
    s_accepted: 'A volunteer is on the way',
    s_picked_up: 'Volunteer is with the person',
    s_at_shelter: 'Reached a night shelter',
    urgency: 'Urgency',
    shelter: 'Shelter',
    emergency: 'If the person is unconscious or injured, call 112 now.',
    back: 'Back',
  },
  hi: {
    tagline: 'आज रात कोई ठंड से न मरे।',
    navReport: 'सूचना दें',
    navRisk: 'जोखिम नक्शा',
    navVolunteer: 'स्वयंसेवक',
    inCity: '{city} में',
    intro: 'किसी को ठंड में बाहर सोते देखा? 20 सेकंड में बताइए। स्वयंसेवक उन्हें खाली बिस्तर वाले नज़दीकी रैन बसेरे तक पहुँचाएँगे।',
    reportCta: 'ठंड में किसी की सूचना दें',
    riskCta: 'आज रात का जोखिम नक्शा',
    volunteerCta: 'मैं स्वयंसेवक हूँ',
    myReports: 'आपकी हाल की सूचनाएँ',
    privacy: 'लॉगिन नहीं चाहिए। फ़ोटो में चेहरे अपने-आप धुंधले होते हैं। फ़ोटो 7 दिन बाद मिट जाती हैं।',
    coldWave: 'शीतलहर',
    coldWaveOn: 'शीतलहर चेतावनी: {city} में {t}°C है। आज रात बाहर सोने वाले लोग गंभीर खतरे में हैं।',
    reported: 'सूचनाएँ (24 घंटे)',
    sheltered: 'रैन बसेरे पहुँचे',
    onTheWay: 'स्वयंसेवक रास्ते में',
    freeBeds: 'अभी खाली बिस्तर',
    reportTitle: 'ठंड में व्यक्ति की सूचना दें',
    step1: 'वे कहाँ हैं?',
    locating: 'आपकी जगह खोजी जा रही है…',
    locationOk: 'जगह मिल गई। ज़रूरत हो तो पिन खिसकाएँ।',
    locationFail: 'जगह नहीं मिली। नक्शे पर टैप करके पिन लगाएँ।',
    step2: 'फ़ोटो (वैकल्पिक)',
    takePhoto: 'फ़ोटो लें',
    retake: 'फिर से लें',
    step3: 'बताइए (बोलकर या लिखकर)',
    speak: 'टैप करके बोलें',
    recording: 'रिकॉर्ड हो रहा है… रोकने के लिए टैप करें',
    voiceAdded: 'आवाज़ जुड़ गई',
    removeVoice: 'हटाएँ',
    notePlaceholder: 'जैसे: फ्लाईओवर के नीचे बुज़ुर्ग, कंबल नहीं है, काँप रहे हैं',
    voiceHint: 'आप हिंदी, अंग्रेज़ी, तमिल या तेलुगु में बोल सकते हैं।',
    submit: 'सूचना भेजें',
    sending: 'भेजा जा रहा है…',
    needSomething: 'फ़ोटो, आवाज़ या कुछ शब्द जोड़ें।',
    trackTitle: 'धन्यवाद। मदद भेजी जा रही है।',
    trackKeep: 'प्रगति देखने के लिए यह पेज खुला रखें।',
    s_open: 'सूचना मिली',
    s_triaged: 'AI ने ज़रूरत और नज़दीकी रैन बसेरा जाँचा',
    s_accepted: 'स्वयंसेवक रास्ते में है',
    s_picked_up: 'स्वयंसेवक व्यक्ति के साथ है',
    s_at_shelter: 'रैन बसेरे पहुँच गए',
    urgency: 'ज़रूरत',
    shelter: 'रैन बसेरा',
    emergency: 'अगर व्यक्ति बेहोश या घायल है, तो अभी 112 पर कॉल करें।',
    back: 'वापस',
  },
}

const LangContext = createContext(null)

function initialLang() {
  try {
    return localStorage.getItem('rbc-lang') || 'en'
  } catch {
    return 'en'
  }
}

export function LangProvider({ children }) {
  const [lang, setLang] = useState(initialLang)
  const toggle = () => {
    const next = lang === 'en' ? 'hi' : 'en'
    setLang(next)
    try {
      localStorage.setItem('rbc-lang', next)
    } catch {
      /* ignore */
    }
  }
  const t = (key, vars = {}) => {
    let s = STRINGS[lang][key] ?? STRINGS.en[key] ?? key
    Object.entries(vars).forEach(([k, v]) => (s = s.replace(`{${k}}`, v)))
    return s
  }
  return <LangContext.Provider value={{ lang, toggle, t }}>{children}</LangContext.Provider>
}

export const useLang = () => useContext(LangContext)
