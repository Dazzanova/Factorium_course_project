#include <stdio.h>

/* Find the greatest common divisor. */
long long gcd(long long a, long long b)
{
    while (b != 0) {
        long long r = a % b;
        a = b;
        b = r;
    }

    return a;
}

/* Calculate (a^e) % n using repeated squaring. */
long long mod_pow(long long a, long long e, long long n)
{
    long long result = 1;
    a %= n;

    while (e > 0) {
        if (e % 2 == 1)
            result = (result * a) % n;

        a = (a * a) % n;
        e /= 2;
    }

    return result;
}

/* Check whether p is prime. */
int is_prime(long long p)
{
    if (p < 2)
        return 0;

    for (long long i = 2; i * i <= p; i++) {
        if (p % i == 0)
            return 0;
    }

    return 1;
}

/* Pollard p-1 works well when a prime factor's p-1 is smooth. */
long long pollard_p_minus_one(long long n, int B)
{
    if (n < 4 || B < 2)
        return 0;

    if (n % 2 == 0)
        return 2;

    long long a = 2;

    for (long long p = 2; p <= B; p++) {
        if (!is_prime(p))
            continue;

        /* Use the largest power of p that does not exceed B. */
        long long power = p;

        while (power <= B / p)
            power *= p;

        a = mod_pow(a, power, n);
    }

    /* A non-trivial gcd may reveal a factor of n. */
    long long factor = gcd(a - 1, n);

    if (factor > 1 && factor < n)
        return factor;

    return 0;
}

int main(void)
{
    long long n = 8051;

    long long factor = pollard_p_minus_one(n, 100);

    if (factor != 0)
        printf("Factor: %lld\n", factor);
    else
        printf("No factor found\n");

    return 0;
}