package android.util;

/** A working SparseIntArray for the JVM unit tests, as {@link SparseArray}. */
public class SparseIntArray {
    private final SparseArray<Integer> map = new SparseArray<>();

    public SparseIntArray() {}

    public SparseIntArray(int capacity) {}

    public int get(int key) {
        return map.get(key, 0);
    }

    public int get(int key, int otherwise) {
        return map.get(key, otherwise);
    }

    public void put(int key, int value) {
        map.put(key, value);
    }

    public void delete(int key) {
        map.delete(key);
    }

    public void clear() {
        map.clear();
    }

    public int size() {
        return map.size();
    }

    public int keyAt(int index) {
        return map.keyAt(index);
    }

    public int valueAt(int index) {
        return map.valueAt(index);
    }

    public int indexOfKey(int key) {
        return map.indexOfKey(key);
    }
}
