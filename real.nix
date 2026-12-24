# The same NixOS machine with the real Claude Code from nixpkgs, set up as docs.hivelab.ca/install says. No internet, nobody signs in, no key.
{ nixpkgs ? <nixpkgs> }:
let pkgs = import nixpkgs { config.allowUnfree = true; };
in
pkgs.testers.runNixOSTest {
  name = "hive-nixos-real-claude";
  nodes.machine = { ... }: {
    virtualisation = { memorySize = 4096; cores = 2; diskSize = 8192; };
    environment.systemPackages = with pkgs; [ git python3 bubblewrap claude-code ];
    users.users.bob = { isNormalUser = true; extraGroups = [ "wheel" ]; };
    security.sudo = { wheelNeedsPassword = false; extraConfig = "Defaults env_keep += \"HIVE_CODEX HIVE_VOICE HIVE_ACCEPT\""; };
  };
  testScript = ''
    machine.wait_for_unit("multi-user.target")
    machine.copy_from_host("${./real.sh}", "/tmp/real.sh")
    machine.copy_from_host("${./real.py}", "/tmp/real.py")
    machine.execute("cp -r ${./tree} /tmp/repo; chmod -R u+w /tmp/repo; chown -R bob: /tmp/repo")
    rc, out = machine.execute("bash /tmp/real.sh 2>&1", timeout=900)
    print(out)
    print("RESULT " + ("PASS" if rc == 0 else "FAILED"))
    assert rc == 0
  '';
}
