// es: what a file is, in words (ui/filekind.js), and who or which chat it is from.
export default {
  "Circuit board": "Placa de circuito", "Board project": "Proyecto de la placa", "Part symbol": "Símbolo de componente", "Part footprint": "Huella de componente", "Board rules": "Reglas de la placa", "Netlist": "Lista de conexiones",
  "Factory file": "Archivo de fabricación", "Factory files": "Archivos de fabricación", "Parts list": "Lista de componentes", "Placement list": "Lista de posiciones", "3D print file": "Archivo de impresión 3D", "3D model code": "Código de modelo 3D",
  "Chip data": "Datos de chip", "Firmware": "Firmware", "Signal plot": "Gráfica de señales", "RF data": "Datos de RF", "Circuit simulation": "Simulación de circuito", "Model library": "Biblioteca de modelos", "Part libraries": "Bibliotecas de componentes", "Lock file": "Archivo de bloqueo",
  "Word document": "Documento de Word", "LaTeX document": "Documento de LaTeX", "Report": "Informe", "Database": "Base de datos", "Settings file": "Archivo de ajustes", "Log": "Registro", "Subtitles": "Subtítulos", "Font": "Tipo de letra",
  "Zip file": "Archivo zip", "Compressed file": "Archivo comprimido", "Compressed files": "Archivos comprimidos", "Code change": "Cambio de código", "Shell script": "Script de shell", "Build script": "Script de compilación", "Voice message": "Mensaje de voz",
  __patterns: [
    [/^(Python|JavaScript|TypeScript|C|C\+\+|Verilog|VHDL|CSS|Rust|Go|Java|Kotlin|Swift|Ruby|Lua|R|Julia|SQL|Tcl|Arduino|Fortran|MATLAB) code$/, "Código $1"], [/^(?!\d+ )([^a-z\s]{1,8}) file$/, "Archivo $1"],
    [/^from you$/, "de ti"], [/^from the agent$/, "del agente"], [/^from (?!the |an? |its |another )(\S.*)$/, "de $1"],
  ],
};
