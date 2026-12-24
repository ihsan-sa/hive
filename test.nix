# A NixOS machine with no internet: the released Hive installed as a person would, once in a spare account, once as root and once with the website's one line by a person with sudo.
# No login or secret: claude is a stub. HIVE_PLAIN keeps the app's address out of this log.
{ pkgs ? import <nixpkgs> { } }:
let
  claude = pkgs.writeShellScriptBin "claude" (builtins.readFile ./stub.sh);
in
pkgs.testers.runNixOSTest {
  name = "hive-nixos";
  nodes.machine = { ... }: {
    virtualisation = { memorySize = 4096; cores = 2; diskSize = 8192; };
    environment.systemPackages = with pkgs; [ git python3 curl bubblewrap claude iproute2 ];
    users.users.alice = { isNormalUser = true; linger = true; };
    users.users.bob = { isNormalUser = true; extraGroups = [ "wheel" ]; };
    # No password to type in a test; the two switches keep it from trying downloads this machine can't make.
    security.sudo = { wheelNeedsPassword = false; extraConfig = "Defaults env_keep += \"HIVE_CODEX HIVE_VOICE HIVE_ACCEPT\""; };
  };
  testScript = ''
    fail = []
    def sh(c, t=300):
        rc, out = machine.execute(c + " 2>&1", timeout=t)
        return rc, out
    def check(name, ok, detail=""):
        print(("RESULT ok   " if ok else "RESULT FAIL ") + name + ((" :: " + detail[-1500:]) if detail and not ok else ""))
        if not ok: fail.append(name)
    machine.wait_for_unit("multi-user.target")
    print("RESULT --   " + sh(". /etc/os-release; echo $PRETTY_NAME, kernel $(uname -r); ls /usr/bin | tr '\\n' ' '; python3 --version")[1])
    check("no /usr/bin/python3", sh("test ! -e /usr/bin/python3")[0] == 0)
    machine.copy_from_host("${./inside.sh}", "/tmp/inside.sh")
    sh("cp -r ${./tree} /tmp/hive; chmod -R u+w /tmp/hive")
    for who, how in (("alice", "account"), ("hive", "root"), ("oneline", "one-line")):
        rc, out = sh(f"bash /tmp/inside.sh {who} {how}", 600)
        print(out)
        check(f"{how} install", rc == 0)
    machine.shutdown()
    machine.start()
    machine.wait_for_unit("multi-user.target")
    machine.sleep(20)
    for s in ("hive-starter", "hive-dash"):
        rc, out = sh(f"su - alice -c 'XDG_RUNTIME_DIR=/run/user/$(id -u alice) systemctl --user is-active {s}'")
        check(f"after a restart, {s}", out.strip().endswith("active") and "inactive" not in out, out)
    print("RESULT " + ("PASS" if not fail else "FAILED: " + ", ".join(fail)))
    assert not fail
  '';
}
