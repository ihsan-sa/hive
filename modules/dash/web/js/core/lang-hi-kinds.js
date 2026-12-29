// hi: what a file is, in words (ui/filekind.js), and who or which chat it is from.
export default {
  "Circuit board": "सर्किट बोर्ड", "Board project": "बोर्ड प्रोजेक्ट", "Part symbol": "पार्ट का सिंबल", "Part footprint": "पार्ट का फ़ुटप्रिंट", "Board rules": "बोर्ड के नियम", "Netlist": "नेटलिस्ट",
  "Factory file": "फ़ैक्टरी फ़ाइल", "Factory files": "फ़ैक्टरी फ़ाइलें", "Parts list": "पार्ट्स की सूची", "Placement list": "पार्ट्स की जगहों की सूची", "3D print file": "3D प्रिंट फ़ाइल", "3D model code": "3D मॉडल का कोड",
  "Chip data": "चिप डेटा", "Firmware": "फ़र्मवेयर", "Signal plot": "सिग्नल का ग्राफ़", "RF data": "RF डेटा", "Circuit simulation": "सर्किट सिमुलेशन", "Model library": "मॉडल लाइब्रेरी", "Part libraries": "पार्ट लाइब्रेरियाँ", "Lock file": "लॉक फ़ाइल",
  "Word document": "Word दस्तावेज़", "LaTeX document": "LaTeX दस्तावेज़", "Report": "रिपोर्ट", "Database": "डेटाबेस", "Settings file": "सेटिंग फ़ाइल", "Log": "लॉग", "Subtitles": "सबटाइटल", "Font": "फ़ॉन्ट",
  "Zip file": "Zip फ़ाइल", "Compressed file": "कंप्रेस की हुई फ़ाइल", "Compressed files": "कंप्रेस की हुई फ़ाइलें", "Code change": "कोड में बदलाव", "Shell script": "शेल स्क्रिप्ट", "Build script": "बिल्ड स्क्रिप्ट", "Voice message": "वॉइस मैसेज",
  __patterns: [
    [/^(Python|JavaScript|TypeScript|C|C\+\+|Verilog|VHDL|CSS|Rust|Go|Java|Kotlin|Swift|Ruby|Lua|R|Julia|SQL|Tcl|Arduino|Fortran|MATLAB) code$/, "$1 कोड"], [/^(?!\d+ )([^a-z\s]{1,8}) file$/, "$1 फ़ाइल"],
    [/^from you$/, "आपसे"], [/^from the agent$/, "एजेंट से"], [/^from (?!the |an? |its |another )(\S.*)$/, "$1 से"],
  ],
};
