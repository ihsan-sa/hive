// ko: what a file is, in words (ui/filekind.js), and who or which chat it is from.
export default {
  "Circuit board": "회로 기판", "Board project": "기판 프로젝트", "Part symbol": "부품 심볼", "Part footprint": "부품 풋프린트", "Board rules": "보드 규칙", "Netlist": "넷리스트",
  "Factory file": "제조 파일", "Factory files": "제조 파일 모음", "Parts list": "부품 목록", "Placement list": "부품 배치 목록", "3D print file": "3D 프린트 파일", "3D model code": "3D 모델 코드",
  "Chip data": "칩 데이터", "Firmware": "펌웨어", "Signal plot": "신호 파형", "RF data": "RF 데이터", "Circuit simulation": "회로 시뮬레이션", "Model library": "모델 라이브러리", "Part libraries": "부품 라이브러리", "Lock file": "잠금 파일",
  "Word document": "Word 문서", "LaTeX document": "LaTeX 문서", "Report": "보고서", "Database": "데이터베이스", "Settings file": "설정 파일", "Log": "로그", "Subtitles": "자막", "Font": "글꼴",
  "Zip file": "Zip 파일", "Compressed file": "압축 파일", "Compressed files": "압축 파일", "Code change": "코드 변경", "Shell script": "셸 스크립트", "Build script": "빌드 스크립트", "Voice message": "음성 메시지",
  __patterns: [
    [/^(Python|JavaScript|TypeScript|C|C\+\+|Verilog|VHDL|CSS|Rust|Go|Java|Kotlin|Swift|Ruby|Lua|R|Julia|SQL|Tcl|Arduino|Fortran|MATLAB) code$/, "$1 코드"], [/^(?!\d+ )([^a-z\s]{1,8}) file$/, "$1 파일"],
    [/^from you$/, "내가 보냄"], [/^from the agent$/, "에이전트가 보냄"], [/^from (?!the |an? |its |another )(\S.*)$/, "$1에서"],
  ],
};
