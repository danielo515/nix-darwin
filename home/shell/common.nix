{ pkgs, ... }: {

  # Common shell aliases for all shells
  home.shellAliases = rec {
    k = "kubectl";
    urldecode =
      "python3 -c 'import sys, urllib.parse as ul; print(ul.unquote_plus(sys.stdin.read()))'";
    urlencode =
      "python3 -c 'import sys, urllib.parse as ul; print(ul.quote_plus(sys.stdin.read()))'";
    grep = "grep --color=auto";
    ".." = "cd ..";
    ls =
      "${pkgs.eza}/bin/exa --color=auto --group-directories-first --classify=always";
    lst = "${ls} --tree";
    la = "${ls} --all";
    ll = "${ls} --all --long --header --group";
    llt = "${ll} --tree";
    tree = "${ls} --tree";

    gco = "git checkout $(git branch | fzf)";
    gcor = "git checkout $(git branch --remote | fzf)";
    gcpbr = "git branch --all --format='%(refname:short)' | sed 's|^origin/||' | awk '!seen[\$0]++' | fzf | tr -d '\\n' | pbcopy";

    claude-alt = "CLAUDE_CONFIG_DIR=$HOME/.claude-alt claude";

  };
}
