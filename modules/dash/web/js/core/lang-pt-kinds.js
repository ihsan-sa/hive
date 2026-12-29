// pt: what a file is, in words (ui/filekind.js), and who or which chat it is from.
export default {
  "Circuit board": "Placa de circuito", "Board project": "Projeto da placa", "Part symbol": "Símbolo de componente", "Part footprint": "Footprint de componente", "Board rules": "Regras da placa", "Netlist": "Lista de conexões",
  "Factory file": "Arquivo de fabricação", "Factory files": "Arquivos de fabricação", "Parts list": "Lista de componentes", "Placement list": "Lista de posições", "3D print file": "Arquivo de impressão 3D", "3D model code": "Código de modelo 3D",
  "Chip data": "Dados de chip", "Firmware": "Firmware", "Signal plot": "Gráfico de sinais", "RF data": "Dados de RF", "Circuit simulation": "Simulação de circuito", "Model library": "Biblioteca de modelos", "Part libraries": "Bibliotecas de componentes", "Lock file": "Arquivo de bloqueio",
  "Word document": "Documento do Word", "LaTeX document": "Documento LaTeX", "Report": "Relatório", "Database": "Banco de dados", "Settings file": "Arquivo de configurações", "Log": "Registro", "Subtitles": "Legendas", "Font": "Fonte",
  "Zip file": "Arquivo zip", "Compressed file": "Arquivo compactado", "Compressed files": "Arquivos compactados", "Code change": "Alteração de código", "Shell script": "Script de shell", "Build script": "Script de compilação", "Voice message": "Mensagem de voz",
  __patterns: [
    [/^(Python|JavaScript|TypeScript|C|C\+\+|Verilog|VHDL|CSS|Rust|Go|Java|Kotlin|Swift|Ruby|Lua|R|Julia|SQL|Tcl|Arduino|Fortran|MATLAB) code$/, "Código $1"], [/^(?!\d+ )([^a-z\s]{1,8}) file$/, "Arquivo $1"],
    [/^from you$/, "de você"], [/^from the agent$/, "do agente"], [/^from (?!the |an? |its |another )(\S.*)$/, "de $1"],
  ],
};
