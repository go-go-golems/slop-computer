//go:build race

package host

// raceDetector: the race runtime is on (go test -race). Its shadow memory
// counts in an eval worker's data size, so memory-limit tests are not
// comparable under it.
const raceDetector = true
