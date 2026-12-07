// A placeholder test-runner verifier: reads the recorded output and exits 0.
// It shows the adapter contract, not a quality check; a real verifier would
// assert something about the text and fail when the assertion does not hold.
process.stdin.resume();
process.stdin.on("end", () => process.exit(0));
