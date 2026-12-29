// id: what a file is, in words (ui/filekind.js), and who or which chat it is from.
export default {
  "Circuit board": "Papan sirkuit", "Board project": "Proyek papan", "Part symbol": "Simbol komponen", "Part footprint": "Footprint komponen", "Board rules": "Aturan papan", "Netlist": "Daftar koneksi",
  "Factory file": "Berkas pabrik", "Factory files": "Berkas pabrik", "Parts list": "Daftar komponen", "Placement list": "Daftar penempatan", "3D print file": "Berkas cetak 3D", "3D model code": "Kode model 3D",
  "Chip data": "Data chip", "Firmware": "Firmware", "Signal plot": "Grafik sinyal", "RF data": "Data RF", "Circuit simulation": "Simulasi sirkuit", "Model library": "Pustaka model", "Part libraries": "Pustaka komponen", "Lock file": "Berkas kunci",
  "Word document": "Dokumen Word", "LaTeX document": "Dokumen LaTeX", "Report": "Laporan", "Database": "Basis data", "Settings file": "Berkas pengaturan", "Log": "Log", "Subtitles": "Subtitel", "Font": "Font",
  "Zip file": "Berkas zip", "Compressed file": "Berkas terkompresi", "Compressed files": "Berkas terkompresi", "Code change": "Perubahan kode", "Shell script": "Skrip shell", "Build script": "Skrip build", "Voice message": "Pesan suara",
  __patterns: [
    [/^(Python|JavaScript|TypeScript|C|C\+\+|Verilog|VHDL|CSS|Rust|Go|Java|Kotlin|Swift|Ruby|Lua|R|Julia|SQL|Tcl|Arduino|Fortran|MATLAB) code$/, "Kode $1"], [/^(?!\d+ )([^a-z\s]{1,8}) file$/, "Berkas $1"],
    [/^from you$/, "dari Anda"], [/^from the agent$/, "dari agen"], [/^from (?!the |an? |its |another )(\S.*)$/, "dari $1"],
  ],
};
