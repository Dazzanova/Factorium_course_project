#include <stdio.h>

/* Euclid's algorithm for the greatest common divisor. */
long long gcd(long long a, long long b)
{
    while (b != 0) {
        long long r = a % b;
        a = b;
        b = r;
    }

    return a;
}

/* Pollard's Rho uses two walks through the same sequence. */
long long pollard_rho(long long n, int max_iterations)
{
    if (n < 4)
        return 0;

    if (n % 2 == 0)
        return 2;

    for (long long c = 1; c < 10; c++) {
        long long x = 2;
        long long y = 2;

        for (int i = 0; i < max_iterations; i++) {
            /* x moves once; y moves twice. */
            x = (x * x + c) % n;

            y = (y * y + c) % n;
            y = (y * y + c) % n;

            long long diff = (x > y) ? x - y : y - x;
            long long factor = gcd(diff, n);

            if (factor == 1)
                continue;

            if (factor < n)
                return factor;

            /* This attempt failed, so try another c. */
            break;
        }
    }

    return 0;
}

int main(void)
{
    long long n = 8051;

    long long factor = pollard_rho(n, 1000);

    if (factor != 0)
        printf("Factor: %lld\n", factor);
    else
        printf("No factor found\n");

    return 0;
}
