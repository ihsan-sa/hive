// fr: what a file is, in words (ui/filekind.js), and who or which chat it is from.
export default {
  "Circuit board": "Circuit imprimé", "Board project": "Projet de la carte", "Part symbol": "Symbole de composant", "Part footprint": "Empreinte de composant", "Board rules": "Règles de la carte", "Netlist": "Liste de connexions",
  "Factory file": "Fichier de fabrication", "Factory files": "Fichiers de fabrication", "Parts list": "Liste des composants", "Placement list": "Liste de placement", "3D print file": "Fichier d'impression 3D", "3D model code": "Code de modèle 3D",
  "Chip data": "Données de puce", "Firmware": "Firmware", "Signal plot": "Tracé de signaux", "RF data": "Données RF", "Circuit simulation": "Simulation de circuit", "Model library": "Bibliothèque de modèles", "Part libraries": "Bibliothèques de composants", "Lock file": "Fichier de verrouillage",
  "Word document": "Document Word", "LaTeX document": "Document LaTeX", "Report": "Rapport", "Database": "Base de données", "Settings file": "Fichier de réglages", "Log": "Journal", "Subtitles": "Sous-titres", "Font": "Police de caractères",
  "Zip file": "Fichier zip", "Compressed file": "Fichier compressé", "Compressed files": "Fichiers compressés", "Code change": "Modification de code", "Shell script": "Script shell", "Build script": "Script de compilation", "Voice message": "Message vocal",
  __patterns: [
    [/^(Python|JavaScript|TypeScript|C|C\+\+|Verilog|VHDL|CSS|Rust|Go|Java|Kotlin|Swift|Ruby|Lua|R|Julia|SQL|Tcl|Arduino|Fortran|MATLAB) code$/, "Code $1"], [/^(?!\d+ )([^a-z\s]{1,8}) file$/, "Fichier $1"],
    [/^from you$/, "de toi"], [/^from the agent$/, "de l'agent"], [/^from (?!the |an? |its |another )(\S.*)$/, "de $1"],
  ],
};
