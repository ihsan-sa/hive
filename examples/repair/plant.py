#!/usr/bin/env python3
"""Plant 132 small bugs in a copy of more-itertools, a well-known Python library, and count the tests that fail.

Run it in an empty folder:  python3 plant.py
It downloads one fixed version of the library from GitHub and makes two things in the folder you are in:
  itertools/       the library and its tests, with one bug in each of 132 functions, as a git project with one commit
  count_tests.py   counts the failing tests: (cd itertools && python3 -IB ../count_tests.py)
It needs Python 3.10 or newer and git, and changes nothing outside that folder.
The list at the end is the answer: don't show it to whoever does the repair."""
import hashlib, io, subprocess, sys, tarfile, urllib.request
from pathlib import Path

COMMIT = "a49d0c5db3087f8788b0c0c9cf11769e1240850d"   # more-itertools on 27 December 2026
FILES = {   # what is taken from it, and the SHA-256 of each file
    "LICENSE": "09f1c8c9e941af3e584d59641ea9b87d83c0cb0fd007eb5ef391a7e2643c1a46",
    "README.rst": "6a5dad4de3ffc03544d72a70cc876e15565b250231557b566f967965d4dd1c5f",
    "more_itertools/__init__.py": "e7988a22d707340f59eb4cc01a4a534994fdcfb8420c01f768b42fd5e9caeccc",
    "more_itertools/__init__.pyi": "e41dde4f338dd4106e38ba1bd6f09f97211bda549deaeb17410f82bfe85791e0",
    "more_itertools/more.py": "679d0d17d15100c2addc6a3d70b577344248cd722de8e8d144d28254a803bc59",
    "more_itertools/more.pyi": "f66ca9b8a3e5cd6102db3b97bf7072bcbc53f95bdb4852f6e736f4131e6a8fa5",
    "more_itertools/py.typed": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    "more_itertools/recipes.py": "1be60fb3d676b25aa7a4f404abe7389ce8aab30d510e06aebb2d57e1a535092f",
    "more_itertools/recipes.pyi": "2dd48ac5ef0b502f989bd2e13923c402994244ee50a4187e2f0d59c348bf2583",
    "tests/__init__.py": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    "tests/test_more.py": "d4b6036290054513945862271d9a107b85d7a006c7fb6f392a04ab1a6bdd6cd0",
    "tests/test_recipes.py": "3b528ebbd78d424f465ac248fb5b96b304e9c67067efe3e09aed4aa7cbd4321e",
}

COUNT = '''"""How many tests fail. Run it from the project's folder: python3 -IB ../count_tests.py"""
import sys, unittest
try:   # a half-finished repair can leave a loop that eats memory: stop at 6 GB
    import resource; resource.setrlimit(resource.RLIMIT_DATA, (6 * 10**9, 6 * 10**9))
except (ImportError, ValueError, OSError): pass
sys.path.insert(0, ".")
result = unittest.TestResult()
unittest.defaultTestLoader.discover("tests", top_level_dir=".").run(result)
failed = {getattr(test, "test_case", test).id() for test, _ in result.failures + result.errors}
if not result.testsRun: sys.exit("No tests ran")
print(f"{len(failed)} of {result.testsRun} tests failing")
'''

def count(repo): return subprocess.run([sys.executable, "-IB", "../count_tests.py"], cwd=repo, capture_output=True, text=True, timeout=600)

def main():
    if sys.version_info < (3, 10): sys.exit("This needs Python 3.10 or newer.")
    repo = Path("itertools")
    for p in (repo, Path("count_tests.py")):
        if p.exists(): sys.exit(f"{p} is already here. Run this in an empty folder.")
    with urllib.request.urlopen(f"https://codeload.github.com/more-itertools/more-itertools/tar.gz/{COMMIT}", timeout=60) as r:
        tar = tarfile.open(fileobj=io.BytesIO(r.read()))
    got, mode = {}, {}
    for name, want in FILES.items():
        m = tar.getmember(f"more-itertools-{COMMIT}/{name}"); got[name], mode[name] = tar.extractfile(m).read(), m.mode
        if hashlib.sha256(got[name]).hexdigest() != want: sys.exit(f"{name} is not the file this was made for. Nothing was written.")
    for name, data in got.items():
        (repo / name).parent.mkdir(parents=True, exist_ok=True); (repo / name).write_bytes(data)
        (repo / name).chmod(mode[name] & 0o755 | 0o600)
    Path("count_tests.py").write_text(COUNT)
    print("As downloaded:", count(repo).stdout.strip())
    bugs = [line.split(" ", 4) for line in BUGS.strip().splitlines()]
    for file in ("more.py", "recipes.py"):
        text = got[f"more_itertools/{file}"].decode()
        for _, _, start, end, new in sorted((b for b in bugs if b[0] == file), key=lambda b: -int(b[2])): text = text[:int(start)] + new + text[int(end):]
        (repo / "more_itertools" / file).write_bytes(text.encode())
    (repo / ".gitignore").write_text("__pycache__/\n")
    git = ["git", "-C", str(repo), "-c", "user.name=owner", "-c", "user.email=owner@example.com", "-c", "commit.gpgsign=false"]
    for args in (["init", "-q"], ["add", "-A"], ["commit", "-qm", "start"]): subprocess.run(git + args, check=True)
    print(f"{len(bugs)} bugs planted:", count(repo).stdout.strip())

# file, function, where the changed text starts and ends, and what is put there
BUGS = """
more.py chunked 5184 5186 is not
more.py first 6102 6104 is not
more.py last 6816 6818 is not
more.py nth_or_last 7461 7462 -
more.py peekable 12438 12439 +
more.py ilen 14278 14279 2
more.py one 18281 18287 is
more.py strictly_n 20195 20197 is not
more.py distinct_permutations 23364 23365 2
more.py intersperse 29285 29286 2
more.py unique_to_each 30462 30463 2
more.py windowed 32031 32032 +
more.py substrings 32870 32871 2
more.py substrings_indexes 33714 33715 +
more.py bucket 36981 36983 !=
more.py spy 37672 37673 2
more.py interleave_evenly 41507 41508 2
more.py interleave_randomly 42914 42915 2
more.py collapse 43923 43924 1
more.py side_effect 46461 46463 is not
more.py sliced 47658 47660 ==
more.py split_at 48977 48978 2
more.py split_before 50149 50150 2
more.py split_after 50884 50886 !=
more.py split_when 52150 52152 !=
more.py split_into 54179 54181 is not
more.py padded 55495 55496 +
more.py repeat_each 55780 55781 3
more.py repeat_last 56432 56434 is not
more.py distribute 57459 57460 2
more.py stagger 57658 57659 1
more.py zip_offset 59893 59894 1
more.py sort_together 62195 62197 !=
more.py unzip 63900 63901 1
more.py divide 65710 65712 <
more.py always_iterable 66998 67000 is not
more.py adjacent 68754 68755 2
more.py numeric_range 75654 75655 2
more.py locate 81960 81961 2
more.py longest_common_prefix 82484 82485 1
more.py _islice_helper 88734 88735 -
more.py consecutive_groups 91668 91669 1
more.py difference 92970 92976 is
more.py seekable 99788 99789 -
more.py exactly_n 101483 101484 +
more.py circular_shifts 102149 102150 1
more.py make_decorator 102446 102447 1
more.py map_reduce 107010 107012 is not
more.py rlocate 108667 108669 is not
more.py replace 111685 111686 1
more.py partitions 112155 112156 -
more.py set_partitions 113633 113639 is
more.py time_limited 115790 115792 !=
more.py only 117035 117041 is
more.py ichunked 118212 118213 +
more.py distinct_combinations 119619 119620 1
more.py map_if 122404 122406 is not
more.py _sample_unweighted 123011 123012 2
more.py _sample_weighted 124467 124468 2
more.py _sample_counted 125218 125219 2
more.py sample 128380 128381 1
more.py is_sorted 129768 129770 is not
more.py callback_iter 132400 132402 is not
more.py windowed_complete 134378 134379 <=
more.py all_unique 135425 135427 is not
more.py nth_product 136504 136505 1
more.py nth_permutation 137611 137613 !=
more.py nth_combination_with_replacement 138416 138417 -
more.py product_index 139883 139884 2
more.py combination_index 141887 141889 <
more.py combination_with_replacement_index 143112 143113 +
more.py permutation_index 143838 143839 2
more.py countable 144524 144525 1
more.py chunked_even 146142 146143 1
more.py zip_broadcast 147672 147674 is not
more.py unique_in_window 149356 149357 1
more.py duplicates_everseen 150204 150210 is
more.py classify_unique 152043 152045 ==
more.py minmax 153723 153725 is not
more.py constrained_batches 156189 156190 1
more.py gray_product 158444 158445 2
more.py partial_product 158570 158571 2
more.py filter_map 162246 162252 is
more.py powerset_of_sets 163018 163019 -
more.py _nth_prime_bounds 166530 166531 2
more.py nth_prime 167308 167309 -
more.py argmin 168460 168461 1
more.py argmax 169146 169147 2
more.py _extract_monotonic 169443 169445 ==
more.py _extract_buffered 170300 170301 2
more.py extract 171234 171235 1
more.py concurrent_tee 173806 173807 <=
more.py _concurrent_tee 174649 174650 1
more.py subfactorial 175386 175387 2
more.py _full_period_lcg 176076 176077 3
recipes.py tabulate 2647 2648 1
recipes.py tail 3454 3455 +
recipes.py consume 4430 4432 is not
recipes.py roundrobin 9930 9931 1
recipes.py partition 10778 10780 is not
recipes.py powerset 11982 11983 -
recipes.py unique_everseen 12861 12863 is not
recipes.py unique_justseen 13540 13541 2
recipes.py iter_except 15125 15131 is
recipes.py random_product 15766 15767 2
recipes.py random_permutation 16876 16878 is not
recipes.py nth_combination 18532 18533 1
recipes.py convolve 20865 20866 2
recipes.py _sliding_window_deque 22372 22373 +
recipes.py sliding_window 23049 23051 !=
recipes.py subslices 23536 23537 3
recipes.py polynomial_from_roots 24191 24192 2
recipes.py iter_index 25735 25736 2
recipes.py sieve 26463 26464 2
recipes.py _factor_pollard 30624 30625 2
recipes.py factor 31525 31526 3
recipes.py polynomial_eval 32243 32244 1
recipes.py polynomial_derivative 33125 33126 2
recipes.py _shift_to_odd 34353 34354 2
recipes.py _strong_probable_prime 34564 34566 !=
recipes.py is_prime 35899 35900 3
recipes.py _running_median_minheap_and_maxheap 38526 38527 1
recipes.py _running_median_windowed 39429 39430 3
recipes.py running_median 40508 40510 <
recipes.py _windowed_running_mean 40983 40984 >=
recipes.py running_mean 41895 41897 is not
recipes.py _windowed_running_min 42499 42500 2
recipes.py running_min 43364 43365 1
recipes.py _windowed_running_max 43847 43848 >=
recipes.py running_max 44615 44617 is not
recipes.py running_statistics 45742 45743 2
recipes.py random_derangement 46216 46217 1
"""

if __name__ == "__main__": main()
