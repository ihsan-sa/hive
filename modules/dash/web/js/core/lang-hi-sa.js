// Hindi: the words new with look A's Settings in six sections (views/settings.js saRender). Exact English keys.
const SELF = {
  "Accounts and limits": "खाते और सीमाएँ",
  "Purchases": "ख़रीदारी",
  "Devices and sign-in": "डिवाइस और साइन-इन",
  "Advanced": "उन्नत",
  "Don't use this account": "इस खाते का उपयोग न करें",
  "Weekly line": "साप्ताहिक सीमा",
  "Projects export and import": "प्रोजेक्ट निर्यात और आयात",
  "Models and power": "मॉडल और पावर",
  "Data and secrets": "डेटा और सीक्रेट",
  "This Hive": "यह Hive",
  "Back to Settings": "सेटिंग्स पर वापस",
  "Weekly use not read yet": "इस हफ़्ते का उपयोग अभी पढ़ा नहीं गया",
  "Style": "शैली",
  "For sites that turn agents away, like Etsy or Mouser: sign the Hive's browser in once and agents read the pages. They never buy, post or change anything. No banks or payment sites.": "Etsy या Mouser जैसी साइटों के लिए, जो एजेंटों को रोकती हैं: Hive के ब्राउज़र में एक बार साइन इन करें और एजेंट पेज पढ़ सकेंगे। वे कभी कुछ ख़रीदते, पोस्ट करते या बदलते नहीं। बैंक या भुगतान साइटें नहीं।",
  __patterns: [
    [/^Don't use (?!this account$)(.+)$/, "$1 का उपयोग न करें"],
    [/^(\d+(?:[.,]\d+)?%) of the week used$/, "हफ़्ते का $1 उपयोग हुआ"],
  ],
};
export default SELF;
