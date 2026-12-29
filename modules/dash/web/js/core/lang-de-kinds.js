// de: what a file is, in words (ui/filekind.js), and who or which chat it is from.
export default {
  "Circuit board": "Platine", "Board project": "Platinenprojekt", "Part symbol": "Bauteilsymbol", "Part footprint": "Bauteil-Footprint", "Board rules": "Platinenregeln", "Netlist": "Netzliste",
  "Factory file": "Fertigungsdatei", "Factory files": "Fertigungsdateien", "Parts list": "Stückliste", "Placement list": "Bestückungsliste", "3D print file": "3D-Druck-Datei", "3D model code": "3D-Modell-Code",
  "Chip data": "Chip-Daten", "Firmware": "Firmware", "Signal plot": "Signalverlauf", "RF data": "HF-Daten", "Circuit simulation": "Schaltungssimulation", "Model library": "Modellbibliothek", "Part libraries": "Bauteilbibliotheken", "Lock file": "Sperrdatei",
  "Word document": "Word-Dokument", "LaTeX document": "LaTeX-Dokument", "Report": "Bericht", "Database": "Datenbank", "Settings file": "Einstellungsdatei", "Log": "Log", "Subtitles": "Untertitel", "Font": "Schriftart",
  "Zip file": "Zip-Datei", "Compressed file": "Komprimierte Datei", "Compressed files": "Komprimierte Dateien", "Code change": "Code-Änderung", "Shell script": "Shell-Skript", "Build script": "Build-Skript", "Voice message": "Sprachnachricht",
  __patterns: [
    [/^(Python|JavaScript|TypeScript|C|C\+\+|Verilog|VHDL|CSS|Rust|Go|Java|Kotlin|Swift|Ruby|Lua|R|Julia|SQL|Tcl|Arduino|Fortran|MATLAB) code$/, "$1-Code"], [/^(?!\d+ )([^a-z\s]{1,8}) file$/, "$1-Datei"],
    [/^from you$/, "von dir"], [/^from the agent$/, "vom Agenten"], [/^from (?!the |an? |its |another )(\S.*)$/, "von $1"],
  ],
};
