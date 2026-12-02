# Weekly board
Once a week the tower's h2-board-weekly timer (core/dist/board_weekly.py) pushes a dated commit here. board.yml boots a
stock Ubuntu cloud image under QEMU/KVM (run-vm.sh, the same as the release rigs') and runs inside-board.sh as root:
the released Hive's install line, then `hive module add pcb-flow`, `pcb-flow tools`, `pcb-flow check`, and pcb-flow's
tiny test board to gerbers and a DFM check. Throwaway, no logins, public log. Not part of a release.
