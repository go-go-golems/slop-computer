package access

type Principal struct{ subject string; limits int }

func (p Principal) Narrow(max int) Principal { if max < p.limits { p.limits = max }; return p }
