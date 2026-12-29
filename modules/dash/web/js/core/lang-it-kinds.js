// it: what a file is, in words (ui/filekind.js), and who or which chat it is from.
export default {
  "Circuit board": "Scheda elettronica", "Board project": "Progetto della scheda", "Part symbol": "Simbolo del componente", "Part footprint": "Impronta del componente", "Board rules": "Regole della scheda", "Netlist": "Elenco delle connessioni",
  "Factory file": "File di produzione", "Factory files": "File di produzione", "Parts list": "Elenco dei componenti", "Placement list": "Elenco delle posizioni", "3D print file": "File di stampa 3D", "3D model code": "Codice del modello 3D",
  "Chip data": "Dati del chip", "Firmware": "Firmware", "Signal plot": "Grafico dei segnali", "RF data": "Dati RF", "Circuit simulation": "Simulazione del circuito", "Model library": "Libreria di modelli", "Part libraries": "Librerie di componenti", "Lock file": "File di blocco",
  "Word document": "Documento Word", "LaTeX document": "Documento LaTeX", "Report": "Rapporto", "Database": "Database", "Settings file": "File di impostazioni", "Log": "Registro", "Subtitles": "Sottotitoli", "Font": "Tipo di carattere",
  "Zip file": "File zip", "Compressed file": "File compresso", "Compressed files": "File compressi", "Code change": "Modifica al codice", "Shell script": "Script di shell", "Build script": "Script di compilazione", "Voice message": "Messaggio vocale",
  __patterns: [
    [/^(Python|JavaScript|TypeScript|C|C\+\+|Verilog|VHDL|CSS|Rust|Go|Java|Kotlin|Swift|Ruby|Lua|R|Julia|SQL|Tcl|Arduino|Fortran|MATLAB) code$/, "Codice $1"], [/^(?!\d+ )([^a-z\s]{1,8}) file$/, "File $1"],
    [/^from you$/, "da te"], [/^from the agent$/, "dall'agente"], [/^from (?!the |an? |its |another )(\S.*)$/, "da $1"],
  ],
};
