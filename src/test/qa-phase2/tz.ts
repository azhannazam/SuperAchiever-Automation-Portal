// Git Bash on Windows does not forward TZ to Node; set it from QA_TZ at runtime
// (Node re-reads process.env.TZ when it changes). Import this FIRST.
if (process.env.QA_TZ) process.env.TZ = process.env.QA_TZ;
export {};
