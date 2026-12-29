// ja: what a file is, in words (ui/filekind.js), and who or which chat it is from.
export default {
  "Circuit board": "回路基板", "Board project": "基板プロジェクト", "Part symbol": "部品シンボル", "Part footprint": "部品フットプリント", "Board rules": "基板ルール", "Netlist": "ネットリスト",
  "Factory file": "製造ファイル", "Factory files": "製造ファイル一式", "Parts list": "部品表", "Placement list": "部品配置表", "3D print file": "3Dプリント用ファイル", "3D model code": "3Dモデルのコード",
  "Chip data": "チップデータ", "Firmware": "ファームウェア", "Signal plot": "信号波形", "RF data": "RF データ", "Circuit simulation": "回路シミュレーション", "Model library": "モデルライブラリ", "Part libraries": "部品ライブラリ", "Lock file": "ロックファイル",
  "Word document": "Word 文書", "LaTeX document": "LaTeX 文書", "Report": "レポート", "Database": "データベース", "Settings file": "設定ファイル", "Log": "ログ", "Subtitles": "字幕", "Font": "フォント",
  "Zip file": "Zip ファイル", "Compressed file": "圧縮ファイル", "Compressed files": "圧縮ファイル", "Code change": "コードの変更", "Shell script": "シェルスクリプト", "Build script": "ビルドスクリプト", "Voice message": "音声メッセージ",
  __patterns: [
    [/^(Python|JavaScript|TypeScript|C|C\+\+|Verilog|VHDL|CSS|Rust|Go|Java|Kotlin|Swift|Ruby|Lua|R|Julia|SQL|Tcl|Arduino|Fortran|MATLAB) code$/, "$1 コード"], [/^(?!\d+ )([^a-z\s]{1,8}) file$/, "$1 ファイル"],
    [/^from you$/, "あなたから"], [/^from the agent$/, "エージェントから"], [/^from (?!the |an? |its |another )(\S.*)$/, "$1 から"],
  ],
};
